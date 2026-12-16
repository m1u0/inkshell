import type { Point, Rect } from '../../shared/types'
import { bottom, grow, right } from './geometry'

/** The tutor's amber marks, drawn the way a hand would: closed, slightly uneven, ends overlapping. */

/** Space between the marked term and the line around it. */
const MARGIN = 8

/** A rounded loop around a term. The last points run past the first, like a pen closing a circle. */
export function ring(target: Rect): Point[] {
  const { x, y, width, height } = grow(target, MARGIN)
  const start = -1.95
  const steps = 34
  const points: Point[] = []
  for (let i = 0; i <= steps; i++) {
    const t = start + (i / steps) * (Math.PI * 2 + 0.34)
    // Between an ellipse and a rounded box, so a tall or wide term still fits inside.
    const k = 2 / 2.7
    const wobble = 1 + 0.012 * Math.sin(t * 3 + 1) + (i / steps) * 0.02
    points.push([
      x + width / 2 + (width / 2) * wobble * Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** k,
      y + height / 2 + (height / 2) * wobble * Math.sign(Math.sin(t)) * Math.abs(Math.sin(t)) ** k
    ])
  }
  return points
}

export function underline(target: Rect): Point[] {
  const y = bottom(target) + 5
  const { x, width } = target
  return [
    [x - 2, y + 1],
    [x + width * 0.35, y - 0.6],
    [x + width * 0.7, y + 0.2],
    [right(target) + 2, y - 0.8]
  ]
}
