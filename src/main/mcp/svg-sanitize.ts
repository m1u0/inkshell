import { XMLParser, XMLValidator } from 'fast-xml-parser'

const tags = new Set(
  'svg g defs path rect line polyline polygon circle ellipse text tspan title desc use marker clipPath linearGradient radialGradient stop'.split(
    ' '
  )
)
const attrs = new Set(
  (
    'id x y x1 y1 x2 y2 dx dy width height cx cy r rx ry d points transform ' +
    'fill stroke stroke-width stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset ' +
    'opacity fill-opacity stroke-opacity fill-rule clip-rule clip-path vector-effect text-anchor dominant-baseline ' +
    'alignment-baseline baseline-shift font-size font-family font-weight font-style letter-spacing marker-start marker-mid marker-end ' +
    'offset stop-color stop-opacity gradientUnits gradientTransform markerWidth markerHeight refX refY orient markerUnits viewBox preserveAspectRatio color href xlink:href'
  ).split(' ')
)
const idPattern = /^[A-Za-z_][\w.-]*$/
const ink = '#1E222B'
const escape = (text: string) =>
  text
    .replace(/&(?!(?:lt|gt|amp|apos|quot);)/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
type XmlNode = Record<string, unknown>

function viewBox(value: string) {
  const numbers = value
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  const [, , w, h] = numbers
  if (numbers.length !== 4 || !numbers.every(Number.isFinite) || !w || !h || w < 0 || h < 0)
    throw new Error('Use a viewBox with four numbers and positive width and height')
  return { value: numbers.join(' '), w, h }
}

function paint(value: string, attribute: string) {
  const clear = attribute === 'fill' || attribute === 'stroke' ? 'none' : 'transparent'
  const amber = '#C07A00'
  if (/^(none|transparent|white)$/i.test(value)) return clear
  if (/^mark$/i.test(value)) return amber
  if (/^[a-z]+$/i.test(value)) return ink

  let channels: number[]
  let alpha = 1
  if (/^#(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})$/i.test(value)) {
    const digits = value.slice(1)
    const expanded = digits.length <= 4 ? digits.replace(/./g, '$&$&') : digits
    channels = [0, 2, 4].map((i) => parseInt(expanded.slice(i, i + 2), 16))
    if (expanded.length === 8) alpha = parseInt(expanded.slice(6), 16) / 255
  } else {
    const css = /^rgba?\(([^()]*)\)$/i.exec(value)?.[1]?.trim()
    if (!css) throw new Error('Use ink, currentColor, #C07A00, rgb(), rgba() or none for paint')
    const parts = css.includes(',')
      ? css.split(',').map((part) => part.trim())
      : css.replace('/', ' ').split(/\s+/)
    if (
      parts.length < 3 ||
      parts.length > 4 ||
      parts.some((part) => !/^(?:\d+(?:\.\d*)?|\.\d+)%?$/.test(part))
    )
      throw new Error('Use three RGB channels with an optional numeric or percentage alpha')
    const channel = (part: string, max: number) =>
      Math.min(max, part.endsWith('%') ? (parseFloat(part) / 100) * max : Number(part))
    channels = parts.slice(0, 3).map((part) => channel(part, 255))
    if (parts[3]) alpha = channel(parts[3], 1)
  }
  if (!alpha || Math.min(...channels) >= 230) return clear
  const isAmber = channels[0] === 192 && channels[1] === 122 && channels[2] === 0
  if (alpha === 1) return isAmber ? amber : ink
  // Keep paint alpha independent of fill-opacity, stroke-opacity and group opacity.
  return 'rgba(' + (isAmber ? '192,122,0' : '30,34,43') + ',' + alpha + ')'
}

// Bound the expanded drawing, not only its XML size. A short chain of
// definitions can multiply thousands of times through nested <use> tags.
function checkReferences(ids: Map<string, XmlNode>, refs: Map<XmlNode, string[]>, root: XmlNode) {
  const active = new Set<XmlNode>()
  const costs = new Map<XmlNode, number>()
  function visit(node: XmlNode, depth: number): number {
    if (depth > 64 || active.has(node)) throw new Error('Remove recursive or deeply nested SVG references')
    const cached = costs.get(node)
    if (cached) return cached
    active.add(node)
    let cost = 1
    for (const id of refs.get(node) ?? []) {
      const target = ids.get(id)
      if (!target) throw new Error('Missing SVG definition #' + id)
      cost += visit(target, depth + 1)
    }
    const children = node[Object.keys(node)[0]!]
    if (Array.isArray(children)) for (const child of children) cost += visit(child, depth + 1)
    if (cost > 30000) throw new Error('Simplify repeated SVG elements')
    active.delete(node)
    costs.set(node, cost)
    return cost
  }
  visit(root, 0)
}

export function sanitizeSvg(source: string, requestedWidth?: number) {
  if (source.length > 200_000) throw new Error('SVG exceeds 200000 characters')
  if (/<[!?]|&(?!(?:amp|apos|quot|lt|gt);)|[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(source))
    throw new Error('Remove declarations, comments, entities or control characters from SVG')
  const valid = XMLValidator.validate(source)
  if (valid !== true) throw new Error('SVG line ' + valid.err.line + ': ' + valid.err.msg)
  const nodes: XmlNode[] = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    processEntities: false,
    parseTagValue: false,
    trimValues: false,
    maxNestedTags: 48
  }).parse(source.trim())
  const root = nodes[0]
  if (!root || nodes.length !== 1 || !Array.isArray(root.svg)) throw new Error('Expected one <svg> root')
  const dimensions = root[':@'] as Record<string, string> | undefined
  const size = (key: string) => Number(dimensions?.['@_' + key]?.replace(/px$/, ''))
  if (!dimensions?.['@_viewBox'] && !(size('width') > 0 && size('height') > 0))
    throw new Error('Add viewBox="0 0 width height" or explicit pixel width and height')
  const box = viewBox(dimensions?.['@_viewBox'] ?? '0 0 ' + size('width') + ' ' + size('height'))
  const natural = size('width')
  const width = requestedWidth ?? (natural > 0 ? natural : Math.min(800, box.w))
  const height = (width * box.h) / box.w
  if (!(width > 0 && height > 0 && width <= 4000 && height <= 4000))
    throw new Error('SVG must fit within 4000 × 4000')
  let count = 0
  const ids = new Map<string, XmlNode>()
  const refs = new Map<XmlNode, string[]>()
  // Emit only known names and escaped values. Never pass the input XML to an image decoder.
  function emit(node: XmlNode, inDefinition = false, inheritedStroke = 'none'): string {
    if (++count > 5000) throw new Error('Simplify SVG to fewer than 5000 nodes')
    const tag = Object.keys(node)[0]!
    if (tag === '#text') return escape(String(node[tag]))
    if (!tags.has(tag) || (tag === 'svg' && node !== root))
      throw new Error('Unsupported SVG element <' + tag + '>')
    const properties = new Map<string, string>()
    if (node === root) {
      properties.set('xmlns', 'http://www.w3.org/2000/svg')
      properties.set('viewBox', box.value)
      properties.set('width', String(width))
      properties.set('height', String(height))
      properties.set('fill', ink)
      // Labels that name no font look like the rest of the board.
      properties.set('font-family', 'Helvetica Neue, Arial, sans-serif')
    }
    for (const [key, raw] of Object.entries(node[':@'] ?? {})) {
      const name = key.slice(2)
      if (node === root && ['xmlns', 'xmlns:xlink', 'viewBox', 'width', 'height', 'x', 'y'].includes(name)) continue
      if (!attrs.has(name)) throw new Error('Unsupported SVG attribute ' + name + ' on <' + tag + '>')
      let value = String(raw).trim()
      if (name === 'id') {
        if (!idPattern.test(value) || ids.has(value)) throw new Error('Invalid or duplicate SVG id ' + value)
        ids.set(value, node)
      } else if (name === 'href' || name === 'xlink:href') {
        if (tag !== 'use' || !value.startsWith('#') || !idPattern.test(value.slice(1)))
          throw new Error('Use only local <use href="#id"> references')
        refs.set(node, [...(refs.get(node) ?? []), value.slice(1)])
        properties.set('href', value)
        continue
      } else if (
        /^(?:marker-(?:start|mid|end)|clip-path)$/.test(name) ||
        (['fill', 'stroke'].includes(name) && value.startsWith('url('))
      ) {
        const ref = /^url\(#([A-Za-z_][\w.-]*)\)$/.exec(value)?.[1]
        if (!ref) throw new Error('Use only local url(#id) references')
        refs.set(node, [...(refs.get(node) ?? []), ref])
      } else if (['fill', 'stroke', 'color', 'stop-color'].includes(name)) value = paint(value, name)
      else if (name === 'viewBox') value = viewBox(value).value
      else if (name === 'font-family') {
        value = value.replaceAll('&quot;', '"').replaceAll('&apos;', "'")
        if (!value.split(',').every((part) => /^(?:[\w .-]+|"[\w .-]+"|'[\w .-]+')$/.test(part.trim())))
          throw new Error('Invalid SVG font-family')
      } else if (/url\s*\(|[^\w\s.,()+%\-]/i.test(value)) throw new Error('Invalid SVG value for ' + name)
      properties.set(name, value)
    }
    const [left, top] = box.value.split(' ').map(Number)
    const covers = (axis: string, dimension: string, start: number, extent: number) => {
      const length = properties.get(dimension)
      return (
        length === '100%' ||
        (Number(properties.get(axis) ?? 0) === start && Number(length?.replace(/px$/, '')) >= extent)
      )
    }
    const stroke = properties.get('stroke') ?? inheritedStroke
    if (
      tag === 'rect' &&
      !inDefinition &&
      covers('x', 'width', left!, box.w) &&
      covers('y', 'height', top!, box.h)
    ) {
      if (stroke === 'none') return ''
      properties.set('fill', 'none')
    }
    const nested = inDefinition || tag === 'defs' || tag === 'marker' || tag === 'clipPath'
    const body = (node[tag] as XmlNode[]).map((child) => emit(child, nested, stroke)).join('')
    return (
      '<' +
      tag +
      [...properties].map(([k, v]) => ' ' + k + '="' + escape(v) + '"').join('') +
      '>' +
      body +
      '</' +
      tag +
      '>'
    )
  }
  const svg = emit(root)
  checkReferences(ids, refs, root)
  return { svg, width, height }
}
