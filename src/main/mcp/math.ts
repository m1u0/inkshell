import type { Nodes } from 'mdast'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import { hideMath, readTutor } from '../../shared/markdown'
import type { BoardRun } from '../../shared/types'
import { parentPort } from 'node:worker_threads'
import { mathjax } from 'mathjax-full/js/mathjax.js'
import { TeX } from 'mathjax-full/js/input/tex.js'
import { SVG } from 'mathjax-full/js/output/svg.js'
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js'
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js'
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js'
import 'mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js'

const adaptor = liteAdaptor()
RegisterHTMLHandler(adaptor)
// No HTML, dynamic extensions, user macros or cross-image references.
const inputJax = new TeX({
  packages: ['base', 'ams', 'boldsymbol'],
  formatError: (_jax: unknown, error: Error) => {
    throw new Error('LaTeX: ' + error.message)
  }
})
const mathDocument = mathjax.document('', {
  InputJax: inputJax,
  OutputJax: new SVG({ fontCache: 'none' }),
  compileError: (_doc: unknown, _math: unknown, error: Error) => {
    throw error
  }
})

export function renderMath(latex: string, scale = 1, display = true) {
  if (!latex.trim() || latex.length > 4000) throw new Error('Supply 1–4000 characters of LaTeX')
  inputJax.reset()
  const node = adaptor.firstChild(mathDocument.convert(latex, { display }))!
  if (adaptor.kind(node) !== 'svg') throw new Error('LaTeX did not produce an equation')
  const svgNode = node as Parameters<typeof adaptor.getAttribute>[0]
  const [, top, w, h] = adaptor.getAttribute(svgNode, 'viewBox')?.split(/\s+/).map(Number) ?? []
  // MathJax's SVG viewBox uses 1000 units per em.
  const width = (w ?? 0) * 0.024 * scale
  const height = (h ?? 0) * 0.024 * scale
  if (!(width > 0 && height > 0 && width <= 4000 && height <= 4000))
    throw new Error('Use a nonempty equation under 4000 px per side')
  adaptor.setAttribute(svgNode, 'width', String(width))
  adaptor.setAttribute(svgNode, 'height', String(height))
  adaptor.removeAttribute(svgNode, 'style')
  const svg = adaptor
    .outerHTML(svgNode)
    .replace(/currentColor/g, '#1E222B')
    // MathJax leaves the rules in arrays and around boxes to a stylesheet, which a picture does not have.
    .replace(/<(line|rect) data-(?=line|frame)/g, '<$1 stroke-width="70" fill="none" data-')
  if (/data-mml-node="merror"|<merror|href=|<script/i.test(svg))
    throw new Error('Invalid LaTeX or unsupported link')
  return { svg, width, height, baseline: -(top ?? 0) * 0.024 * scale }
}

const markdown = unified().use(remarkParse).use(readTutor)
const plain = { bold: false, italic: false, code: false, heading: false }

/** One capped worker job per placement, including every inline formula. Never emit HTML from Markdown. */
export function renderContent(content: string): BoardRun[] {
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\p{Cs}]/u.test(content))
    throw new Error('Invalid character in content. Escape LaTeX backslashes in JSON.')
  let runs: BoardRun[] = []
  let formulas = 0
  let bytes = 0
  let indent = 0
  function newline(gap: number) {
    const last = runs.at(-1)
    if (!last) return
    if (last.type === 'break') last.gap = Math.max(last.gap, gap)
    else runs.push({ type: 'break', gap, indent })
  }
  function visit(node: Nodes, style = plain) {
    switch (node.type) {
      case 'formula': {
        if (++formulas > 80) throw new Error('Use at most 80 equations per placement')
        const vector = renderMath(node.value, node.display ? 1 : 20 / 24, node.display)
        bytes += vector.svg.length
        if (bytes > 4_000_000) throw new Error('Simplify the equations')
        runs.push({ type: 'math', display: node.display, ...vector })
        return
      }
      case 'text':
        if (node.value.includes('$$')) throw new Error('Close display math with $$')
        runs.push({ type: 'text', ...style, text: node.value })
        return
      case 'inlineCode':
        runs.push({ type: 'text', ...style, code: true, text: node.value })
        return
      case 'code':
        runs.push({ type: 'code', text: node.value })
        return newline(10)
      case 'table': {
        const align = node.children[0]!.children.map((_, i) => node.align?.[i] ?? 'left')
        const outer = runs
        const rows = node.children.map((row) =>
          align.map((_, i) => {
            runs = []
            if (row.children[i]) visit(row.children[i])
            // A cell holds words, formulas and new lines, and no blocks.
            return runs as Extract<BoardRun, { type: 'text' | 'math' | 'break' }>[]
          })
        )
        runs = outer
        runs.push({ type: 'table', align, rows })
        return newline(10)
      }
      case 'break':
        return newline(0)
      case 'thematicBreak':
        return newline(16)
      case 'list': {
        indent++
        node.children.forEach((item, i) => {
          runs.push({ type: 'marker', text: node.ordered ? (node.start ?? 1) + i + '.' : '•', indent })
          visit(item, style)
        })
        indent--
        // What comes next is not in this list.
        const last = runs.at(-1)
        if (last?.type === 'break') last.indent = indent
        return
      }
      case 'heading':
        style = { ...style, bold: true, heading: true }
        break
      case 'strong':
        style = { ...style, bold: true }
        break
      case 'emphasis':
        style = { ...style, italic: true }
        break
      case 'html':
      case 'image':
      case 'imageReference':
        throw new Error('Use plain Markdown and supply diagrams separately in svg')
    }
    if ('children' in node) for (const child of node.children) visit(child, style)
    if (node.type === 'paragraph' || node.type === 'heading') newline(10)
  }
  visit(markdown.runSync(markdown.parse(hideMath(content))) as Nodes)
  if (runs.at(-1)?.type === 'break') runs.pop()
  if (!runs.length) throw new Error('Supply visible text or math')
  return runs
}

// Electron-vite builds this module as an independent worker entry point.
parentPort?.on('message', ({ content }) => {
  try {
    parentPort!.postMessage({ value: renderContent(content) })
  } catch (error) {
    parentPort!.postMessage({ error: String(error) })
  }
})
