import type { Point } from '../../shared/types'

/** Shortest stroke worth straightening. */
const MIN_LENGTH = 40

/** True when a stroke is close enough to a line that holding still should straighten it. */
export function isNearlyStraight(points: readonly Point[], zoom = 1): boolean {
  const a = points[0]
  const b = points.at(-1)
  if (!a || !b || points.length < 4) return false
  const length = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (length * zoom < MIN_LENGTH) return false
  const allowed = length * 0.09 + 3 / zoom
  return points.every((p) => Math.abs((b[1] - a[1]) * p[0] - (b[0] - a[0]) * p[1] + b[0] * a[1] - b[1] * a[0]) / length <= allowed)
}

/** The straight stroke from a to b. Nearly level or upright lines become exactly so. */
export function straightLine(a: Point, b: Point): Point[] {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const end: Point = Math.abs(dy) < Math.abs(dx) * 0.06 ? [b[0], a[1]] : Math.abs(dx) < Math.abs(dy) * 0.06 ? [a[0], b[1]] : b
  return [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => [a[0] + (end[0] - a[0]) * t, a[1] + (end[1] - a[1]) * t])
}
