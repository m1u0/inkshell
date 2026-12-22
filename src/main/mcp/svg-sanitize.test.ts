import { expect, it } from 'vitest'
import { sanitizeSvg } from './svg-sanitize'

const wrap = (body: string) => '<svg viewBox="0 0 200 100">' + body + '</svg>'
it('normalizes dimensions, references and ink without rasterizing', () => {
  const art = sanitizeSvg(
    wrap(`<defs>
    <path id="symbol" d="M0,0 L100,30"/>
    <marker id="arrow"><path d="M0 0 L20 5"/></marker></defs>
    <use xlink:href="#symbol" stroke="currentColor" marker-end="url(#arrow)"/>
    <text>A &amp; B</text>`),
    320
  )
  expect(art.height).toBe(160)
  expect(art.svg).toContain('href="#symbol"')
  expect(art.svg).toContain('url(#arrow)')
  expect(art.svg).toContain('#1E222B')
  expect(art.svg).not.toContain('currentColor')
  expect(sanitizeSvg('<svg width="10px" height="30"/>').svg).toContain('viewBox="0 0 10 30"')
})
it.each(['white', '#fff', '#F9F8F6', '#fffafa', 'rgb(250, 247, 237)'])(
  'leaves paper transparent for %s',
  (color) => {
    const art = sanitizeSvg(wrap('<rect width="100%" height="100%"/><circle fill="' + color + '"/>'))
    expect(art.svg).not.toContain('<rect')
    expect(art.svg).toContain('fill="none"')
  }
)
it.each([
  '<script>alert(1)</script>',
  '<g onload="evil()"/>',
  '<g onClick="evil"/>',
  '<style/>',
  '<foreignObject/>',
  '<image href="file:///etc/hosts"/>',
  '<use href="javascript:evil"/>',
  '<use href="https://example.org"/>',
  '<path fill="url(https://example.org)"/>',
  '<use href="&#35;foo"/>',
  '<g style="fill:red"/>',
  '<animate/>',
  '<set/>',
  '<g></path>',
  '<g id="cycle"><use href="#cycle"/></g>',
  '<use href="#missing"/>',
  '<!ENTITY x "hi">',
  '<path stroke="uRl(//outside)"/>',
  '<text>&boom;</text>'
])('rejects hostile or malformed SVG %s', (body) => {
  expect(() => sanitizeSvg(wrap(body))).toThrow()
})
it('requires sensible dimensions and no DTD', () => {
  expect(() => sanitizeSvg('<svg/>')).toThrow(/viewBox/)
  expect(() => sanitizeSvg('<!DOCTYPE svg>' + wrap(''))).toThrow()
  expect(() => sanitizeSvg('<svg viewBox="0 0 -1 0"/>')).toThrow(/positive/)
})
it('keeps nested local symbols and rejects expansion bombs', () => {
  const defs = '<path id="part" d="M0 0L1 1"/><g id="symbol"><use href="#part"/></g>'
  expect(sanitizeSvg(wrap('<defs>' + defs + '</defs><use href="#symbol"/>')).svg).toContain('#part')
  const chain = Array.from(
    { length: 16 },
    (_, i) => '<g id="g' + (i + 1) + '"><use href="#g' + i + '"/><use href="#g' + i + '"/></g>'
  ).join('')
  expect(() => sanitizeSvg(wrap('<g id="g0"/>' + chain))).toThrow(/repeated/)
})

it.each(['rgba(0,0,0,0)', '#00000000', '#abc0', 'rgb(12 33 44 / 0%)', 'transparent'])(
  'keeps fully transparent paint invisible for %s',
  (color) => {
    const { svg } = sanitizeSvg(
      wrap('<circle stroke="' + color + '" fill="' + color + '"/><stop stop-color="' + color + '"/>')
    )
    expect(svg).toContain('stroke="none" fill="none"')
    expect(svg).toContain('stop-color="transparent"')
  }
)
it.each([
  ['rgba(0,0,0,.25)', 'rgba(30,34,43,0.25)'],
  ['#0008', 'rgba(30,34,43,' + 136 / 255 + ')'],
  ['#C07A0080', 'rgba(192,122,0,' + 128 / 255 + ')'],
  ['rgb(0 0 0 / 30%)', 'rgba(30,34,43,0.3)']
])('retains the alpha channel independently of stroke-opacity for %s', (input, expected) => {
  expect(sanitizeSvg(wrap('<path stroke="' + input + '" stroke-opacity=".4"/>')).svg).toContain(
    'stroke="' + expected + '" stroke-opacity=".4"'
  )
})

it('honors explicit pixel width, preserves frames and keeps their interiors transparent', () => {
  const svg = '<svg width="300px" viewBox="0 0 10 6"><g stroke="black"><rect width="10" height="6"/></g></svg>'
  expect(sanitizeSvg(svg)).toMatchObject({ width: 300, height: 180, svg: expect.stringContaining('<rect width="10" height="6" fill="none"') })
  expect(sanitizeSvg(svg, 100)).toMatchObject({ width: 100, height: 60 })
  expect(sanitizeSvg(svg.replace('300px', '100%')).width).toBe(10)
  expect(() => sanitizeSvg(svg.replace('300px', '5000'))).toThrow(/4000/)
})

it('accepts quoted fonts and subscripts without accepting CSS or external references', () => {
  const text = `<text font-family="'Times New Roman', &quot;Avenir&quot;, sans-serif">V<tspan baseline-shift="sub">in</tspan></text>`
  expect(sanitizeSvg(wrap(text)).svg).toContain(text)
  expect(() => sanitizeSvg(wrap('<text font-family="url(https://example.org)"/>'))).toThrow()
  expect(() => sanitizeSvg(wrap('<text baseline-shift="url(#foo)"/>'))).toThrow()
})
