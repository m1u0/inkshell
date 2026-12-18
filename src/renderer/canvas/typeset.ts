import type { CanvasCommand } from '../../shared/types'

type Placement = Extract<CanvasCommand, { type: 'place' }>
type Vector = NonNullable<Placement['figure']>
type Piece = { width: number; height: number; baseline: number; draw(x: number, top: number): string }

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const vectorAt = (v: Vector, x: number, y: number, scale: number) =>
  `<g transform="translate(${x} ${y}) scale(${scale})">${v.svg}</g>`

/** Native-size paths for a lone display. A paired figure and its caption share one portable SVG. */
export function typeset({ runs, figure, width, kind }: Placement, available: number): Vector {
  if (!runs.length && figure) return figure
  const first = runs[0]
  if (kind === 'math' && first?.type === 'math') {
    if (!width) return first
    const scale = width / first.width
    return wrap(width, first.height * scale, vectorAt(first, 0, 0, scale))
  }

  const limit = Math.min(width ?? 600, Math.max(300, available)) - 8
  if (limit < 100) throw new Error('Use a column at least 108 board units wide for text')
  const measure = document.createElement('canvas').getContext('2d')!
  const lines: string[] = []
  const centered: { vector: Vector; y: number; scale: number }[] = []
  let widest = 0
  let top = 0
  let x = 0
  let gap = 0
  let space = 0
  let line: { piece: Piece; x: number }[] = []
  let word: Piece[] = []

  function finishLine() {
    if (!line.length) return
    const baseline = Math.max(...line.map(({ piece }) => piece.baseline))
    const descent = Math.max(...line.map(({ piece }) => piece.height - piece.baseline))
    top += gap
    for (const item of line) lines.push(item.piece.draw(item.x, top + baseline - item.piece.baseline))
    widest = Math.max(widest, x)
    top += baseline + descent
    line = []
    x = 0
    gap = 7
  }

  // Keep punctuation with the preceding math, even across Markdown style boundaries.
  function finishWord() {
    if (!word.length) return
    const length = word.reduce((sum, p) => sum + p.width, 0)
    if (x + space + length > limit) finishLine()
    if (x) x += space
    for (const piece of word) {
      if (x + piece.width > limit) finishLine()
      line.push({ piece, x })
      x += piece.width
    }
    word = []
    space = 0
  }

  function block(vector: Vector, before: number) {
    finishWord()
    finishLine()
    const scale = Math.min(1, limit / vector.width)
    top += top ? Math.max(gap, before) : 0
    centered.push({ vector, y: top, scale })
    widest = Math.max(widest, vector.width * scale)
    top += vector.height * scale
    gap = 14
    space = 0
  }

  for (const run of runs) {
    if (run.type === 'break') {
      finishWord()
      finishLine()
      space = 0
      gap = Math.max(gap, 7 + run.gap)
    } else if (run.type === 'math') {
      if (run.display) block(run, 14)
      else {
        const scale = Math.min(1, limit / run.width)
        word.push({
          width: run.width * scale, height: run.height * scale, baseline: run.baseline * scale,
          draw: (x, y) => vectorAt(run, x, y, scale)
        })
      }
    } else {
      const family = run.code ? 'Menlo, monospace' : 'Helvetica Neue, Arial, sans-serif'
      const size = run.heading ? 22 : run.code ? 16 : 18
      const weight = run.bold ? 700 : 400
      const style = run.italic ? 'italic' : 'normal'
      measure.font = `${style} ${weight} ${size}px ${family}`
      const attrs = `font-family="${family}" font-size="${size}" font-weight="${weight}" font-style="${style}"`
      const add = (text: string) => {
        const length = measure.measureText(text).width
        if (length > limit && text.length > 1) {
          for (const char of text) add(char)
          return
        }
        word.push({
          width: length, height: size * 1.2, baseline: size * 0.94,
          draw: (x, y) => `<text x="${x}" y="${y + size * 0.94}" ${attrs} textLength="${length}" lengthAdjust="spacingAndGlyphs">${escape(text)}</text>`
        })
      }
      for (const part of run.text.split(/(\s+)/)) {
        if (!part) continue
        if (/^\s/.test(part)) {
          finishWord()
          space = measure.measureText(' ').width
          if (run.code && part.includes('\n')) finishLine()
        } else add(part)
      }
    }
  }
  finishWord()
  finishLine()
  if (figure) block(figure, 22)
  if (!widest) throw new Error('Supply visible text or math')
  for (const { vector, y, scale } of centered) lines.push(vectorAt(vector, (widest - vector.width * scale) / 2, y, scale))
  return wrap(Math.ceil(widest + 8), Math.ceil(top + 8), '<g transform="translate(4 4)">' + lines.join('') + '</g>')
}

function wrap(width: number, height: number, body: string): Vector {
  if (!(width > 0 && height > 0 && width <= 4000 && height <= 4000)) throw new Error('Split this into shorter placements under 4000 × 4000')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="#1E222B">${body}</svg>`
  return { svg, width, height }
}
