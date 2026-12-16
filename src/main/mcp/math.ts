import { parentPort, workerData } from 'node:worker_threads'
import { mathjax } from 'mathjax-full/js/mathjax.js'
import { TeX } from 'mathjax-full/js/input/tex.js'
import { SVG } from 'mathjax-full/js/output/svg.js'
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js'
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js'
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js'
import 'mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js'

const adaptor = liteAdaptor()
RegisterHTMLHandler(adaptor)

export function renderMath(latex: string, scale = 1) {
  if (!latex.trim() || latex.length > 4000) throw new Error('Supply 1–4000 characters of LaTeX')
  // No HTML, dynamic extensions, user macros or cross-image references.
  const InputJax = new TeX({
    packages: ['base', 'ams', 'boldsymbol'],
    formatError: (_jax: unknown, error: Error) => {
      throw new Error('LaTeX: ' + error.message)
    }
  })
  const document = mathjax.document('', {
    InputJax,
    OutputJax: new SVG({ fontCache: 'none' }),
    compileError: (_doc: unknown, _math: unknown, error: Error) => {
      throw error
    }
  })
  const node = adaptor.firstChild(document.convert(latex, { display: true }))!
  if (adaptor.kind(node) !== 'svg') throw new Error('LaTeX did not produce an equation')
  const svgNode = node as Parameters<typeof adaptor.getAttribute>[0]
  const [, , w, h] = adaptor.getAttribute(svgNode, 'viewBox')?.split(/\s+/).map(Number) ?? []
  // MathJax's SVG viewBox uses 1000 units per em.
  const width = (w ?? 0) * 0.024 * scale
  const height = (h ?? 0) * 0.024 * scale
  if (!(width > 0 && height > 0 && width <= 4000 && height <= 4000))
    throw new Error('Use a nonempty equation under 4000 px per side')
  adaptor.setAttribute(svgNode, 'width', String(width))
  adaptor.setAttribute(svgNode, 'height', String(height))
  adaptor.removeAttribute(svgNode, 'style')
  const svg = adaptor.outerHTML(svgNode).replace(/currentColor/g, '#1E222B')
  if (/data-mml-node="merror"|<merror|href=|<script/i.test(svg))
    throw new Error('Invalid LaTeX or unsupported link')
  return { svg, width, height }
}

// Electron-vite builds this module as an independent worker entry point.
if (workerData?.inkshellMath)
  parentPort?.on('message', ({ latex, scale }) => {
    try {
      parentPort!.postMessage({ value: renderMath(latex, scale) })
    } catch (error) {
      parentPort!.postMessage({ error: String(error) })
    }
  })
