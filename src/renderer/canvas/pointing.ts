import type { Point } from '../../shared/types'
import { boundsOf } from './geometry'

/** A loop the student drew to say "this". It is never part of the scene. */
export interface Loop {
  /** Board coordinates. */
  path: Point[]
  /** What it holds, when it was drawn with the select tool. Those things can be moved and deleted. */
  ids?: readonly string[]
}

/**
 * A big, closed stroke around something is pointing, not writing.
 * `marks` are points on everything else on the board.
 */
export function isLoop(stroke: readonly Point[], marks: Iterable<Point>, zoom = 1): boolean {
  const first = stroke[0]
  const last = stroke.at(-1)
  if (!first || !last || stroke.length < 12) return false
  const box = boundsOf(stroke)
  const size = Math.max(box.width, box.height)
  if (size * zoom < 56 || Math.min(box.width, box.height) * zoom < 24) return false
  if (Math.hypot(first[0] - last[0], first[1] - last[1]) > size * 0.4) return false
  for (const mark of marks) if (insidePolygon(mark, stroke)) return true
  return false
}

export function insidePolygon([x, y]: Point, polygon: readonly Point[]): boolean {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]!
    const [xj, yj] = polygon[j]!
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

export const loopPath = (path: readonly Point[]): string => path.length < 2 ? '' : `M${path.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`

/** Keeps the shape but at most `limit` points. */
export function thin(path: readonly Point[], limit: number): Point[] {
  const step = Math.ceil(path.length / limit)
  return path.filter((_, i) => i % step === 0)
}
