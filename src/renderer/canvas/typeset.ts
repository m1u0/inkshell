import type { BoardRun, CanvasCommand } from '../../shared/types'

type Placement = Extract<CanvasCommand, { type: 'place' }>
type Vector = NonNullable<Placement['figure']>
type Piece = { width: number; height: number; baseline: number; draw(x: number, top: number): string }
/** Text laid out in a column. Where each line starts is not known until the column has its final width. */
type Flow = { lines: { width: number; centered: boolean; draw(x: number): string }[]; width: number; height: number; /** The widest thing that cannot be broken. */ word: number }

/** How far each list is set in. Its bullets and numbers hang in this space. */
const INDENT = 30
const CELL_X = 12
const CELL_Y = 7
/** An empty cell is for the student to fill in. */
const CELL_LEAST = 36

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const vectorAt = (v: Vector, x: number, y: number, scale: number) =>
  `<g transform="translate(${x} ${y}) scale(${scale})">${v.svg}</g>`

const measure = document.createElement('canvas').getContext('2d')!
function font({ code, heading, bold, italic } = { code: false, heading: false, bold: false, italic: false }) {
  const family = code ? 'Menlo, monospace' : 'Helvetica Neue, Arial, sans-serif'
  const size = heading ? 22 : code ? 16 : 18
  const weight = bold ? 700 : 400
  const style = italic ? 'italic' : 'normal'
  measure.font = `${style} ${weight} ${size}px ${family}`
  const attrs = `font-family="${family}" font-size="${size}" font-weight="${weight}" font-style="${style}"`
  return (text: string): Piece => {
    const width = measure.measureText(text).width
    return {
      width, height: size * 1.2, baseline: size * 0.94,
      draw: (x, y) => `<text x="${x}" y="${y + size * 0.94}" ${attrs} textLength="${width}" lengthAdjust="spacingAndGlyphs">${escape(text)}</text>`
    }
  }
}

/** Native-size paths for a lone display. A paired figure and its caption share one portable SVG. */
export function typeset({ runs, figure, width, kind }: Placement, available: number): Vector {
  if (!runs.length && figure) return figure
  const first = runs[0]
  if (kind === 'math' && first?.type === 'math') {
    if (!width) return first
    const scale = width / first.width
    return wrap(width, first.height * scale, vectorAt(first, 0, 0, scale))
  }

  const room = Math.max(300, available) - 8
  const limit = Math.min((width ?? 600) - 8, room)
  if (limit < 100) throw new Error('Use a column at least 108 board units wide for text')
  const { lines, width: widest, height } = flow(runs, limit, room, figure)
  if (!widest) throw new Error('Supply visible text or math')
  const body = lines.map((line) => line.draw(line.centered ? (widest - line.width) / 2 : 0))
  return wrap(Math.ceil(widest + 8), Math.ceil(height + 8), '<g transform="translate(4 4)">' + body.join('') + '</g>')
}

/** Words stay in the column. Code and tables that need more may use all the room there is, rather than become small. */
function flow(runs: readonly BoardRun[], limit: number, room = limit, figure?: Vector): Flow {
  const lines: Flow['lines'] = []
  let widest = 0
  let longest = 0
  let top = 0
  let indent = 0
  let x = 0
  let gap = 0
  let space = 0
  let line: { piece: Piece; x: number }[] = []
  let word: Piece[] = []

  function finishLine() {
    if (line.length) {
      const baseline = Math.max(...line.map(({ piece }) => piece.baseline))
      const descent = Math.max(...line.map(({ piece }) => piece.height - piece.baseline))
      top += gap
      const y = top + baseline
      const items = line
      lines.push({ width: x, centered: false, draw: (left) => items.map(({ piece, x }) => piece.draw(left + x, y - piece.baseline)).join('') })
      widest = Math.max(widest, x)
      top += baseline + descent
      line = []
      gap = 7
    }
    x = indent
  }

  // Keep punctuation with the preceding math, even across Markdown style boundaries.
  function finishWord() {
    if (!word.length) return
    const length = word.reduce((sum, p) => sum + p.width, 0)
    longest = Math.max(longest, length)
    if (x > indent && x + space + length > limit) finishLine()
    if (x > indent) x += space
    for (const piece of word) {
      if (x > indent && x + piece.width > limit) finishLine()
      line.push({ piece, x })
      x += piece.width
    }
    word = []
    space = 0
  }

  function block(vector: Vector, before: number, centered = true) {
    finishWord()
    finishLine()
    const left = centered ? 0 : indent
    const scale = Math.min(1, ((centered ? limit : room) - left) / vector.width)
    top += top ? Math.max(gap, before) : 0
    const y = top
    const width = left + vector.width * scale
    lines.push({ width, centered, draw: (x) => vectorAt(vector, x + left, y, scale) })
    widest = Math.max(widest, width)
    longest = Math.max(longest, width)
    top += vector.height * scale
    gap = 14
    space = 0
  }

  for (const run of runs) {
    if (run.type === 'break') {
      finishWord()
      indent = run.indent * INDENT
      finishLine()
      space = 0
      gap = Math.max(gap, 7 + run.gap)
    } else if (run.type === 'marker') {
      x = indent = run.indent * INDENT
      const piece = font()(run.text)
      line.push({ piece, x: indent - 8 - piece.width })
    } else if (run.type === 'code') block(listing(run.text), 10, false)
    else if (run.type === 'table') block(table(run, limit - indent), 10, false)
    else if (run.type === 'math') {
      if (run.display) block(run, 14)
      else {
        const scale = Math.min(1, (limit - indent) / run.width)
        word.push({
          width: run.width * scale, height: run.height * scale, baseline: run.baseline * scale,
          draw: (x, y) => vectorAt(run, x, y, scale)
        })
      }
    } else {
      const set = font(run)
      const add = (text: string) => {
        const piece = set(text)
        if (piece.width > limit - indent && text.length > 1) for (const char of text) add(char)
        else word.push(piece)
      }
      for (const part of run.text.split(/(\s+)/)) {
        if (!part) continue
        if (/^\s/.test(part)) {
          finishWord()
          space = set(' ').width
        } else add(part)
      }
    }
  }
  finishWord()
  finishLine()
  if (figure) block(figure, 22)
  return { lines, width: widest, height: top, word: longest }
}

/** Code keeps its lines and the space in front of them. */
function listing(text: string): Vector {
  const set = font({ code: true, heading: false, bold: false, italic: false })
  // An SVG would drop ordinary spaces at the start of a line.
  const rows = text.replaceAll('\t', '    ').split('\n').map((row) => (row.trim() ? set(row.trimEnd().replaceAll(' ', '\u00a0')) : null))
  const pitch = 25
  return {
    width: Math.max(1, ...rows.map((row) => row?.width ?? 0)),
    height: rows.length * pitch - 6,
    svg: rows.map((row, i) => row?.draw(0, i * pitch) ?? '').join('')
  }
}

/** Columns are as wide as they need to be. When there is no room for that, the ones with the most to say take more lines. */
function table({ rows, align }: Extract<BoardRun, { type: 'table' }>, limit: number): Vector {
  const cells = rows.map((row, i) => (i ? row : row.map((cell) => cell.map((run) => (run.type === 'text' ? { ...run, bold: true } : run)))))
  const whole = cells.map((row) => row.map((cell) => flow(cell, Infinity)))
  const most = (size: 'width' | 'word') => align.map((_, i) => Math.max(CELL_LEAST, ...whole.map((row) => row[i]!.width && row[i]![size])))
  const sum = (sizes: number[]) => sizes.reduce((total, size) => total + size, 0)
  const wanted = most('width')
  const least = most('word')
  const spare = Math.max(0, limit - 2 * CELL_X * align.length - sum(least))
  const share = Math.min(1, spare / Math.max(1, sum(wanted) - sum(least)))
  const widths = least.map((size, i) => size + (wanted[i]! - size) * share)
  const width = sum(widths) + 2 * CELL_X * align.length

  let y = 0
  let svg = ''
  const rule = (x1: number, y1: number, x2: number, y2: number, strong = false) =>
    `<path d="M${x1} ${y1}L${x2} ${y2}" fill="none" stroke="#1E222B" stroke-width="${strong ? 1.5 : 1}" stroke-opacity="${strong ? 1 : 0.22}"/>`
  cells.forEach((row, r) => {
    // A little more than the measured width, so that rounding never breaks a line.
    const set = row.map((cell, i) => flow(cell, widths[i]! + 0.5))
    const height = Math.max(22, ...set.map((cell) => cell.height))
    if (r) svg += rule(0, y, width, y, r === 1)
    let x = 0
    set.forEach((cell, i) => {
      const lean = align[i] === 'left' ? 0 : align[i] === 'center' ? 0.5 : 1
      const inside = cell.lines.map((line) => line.draw((widths[i]! - line.width) * (line.centered ? 0.5 : lean))).join('')
      svg += `<g transform="translate(${x + CELL_X} ${y + CELL_Y + (height - cell.height) / 2})">${inside}</g>`
      x += widths[i]! + 2 * CELL_X
    })
    y += height + 2 * CELL_Y
  })
  let x = 0
  for (const size of widths.slice(0, -1)) svg += rule((x += size + 2 * CELL_X), 0, x, y)
  return { svg, width, height: y }
}

function wrap(width: number, height: number, body: string): Vector {
  if (!(width > 0 && height > 0 && width <= 4000 && height <= 4000)) throw new Error('Split this into shorter placements under 4000 × 4000')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="#1E222B">${body}</svg>`
  return { svg, width, height }
}
