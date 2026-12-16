import type { Point, Rect } from '../../shared/types'

export const right = (r: Rect): number => r.x + r.width
export const bottom = (r: Rect): number => r.y + r.height

export const grow = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, width: r.width + by * 2, height: r.height + by * 2 })

export const overlaps = (a: Rect, b: Rect): boolean => a.x < right(b) && right(a) > b.x && a.y < bottom(b) && bottom(a) > b.y

export const contains = (outer: Rect, inner: Rect): boolean =>
  inner.x >= outer.x && inner.y >= outer.y && right(inner) <= right(outer) && bottom(inner) <= bottom(outer)

export const holds = (r: Rect, [x, y]: Point): boolean => x > r.x && x < right(r) && y > r.y && y < bottom(r)

/** Distance from a point to the nearest edge; negative inside. */
export const distanceTo = (r: Rect, x: number, y: number): number => Math.max(r.x - x, x - right(r), r.y - y, y - bottom(r))

export function union(rects: readonly Rect[]): Rect | null {
  if (!rects.length) return null
  let [x, y, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const r of rects) {
    x = Math.min(x, r.x)
    y = Math.min(y, r.y)
    x2 = Math.max(x2, right(r))
    y2 = Math.max(y2, bottom(r))
  }
  return { x, y, width: x2 - x, height: y2 - y }
}

export function boundsOf(points: readonly (readonly [number, number])[]): Rect {
  let [x, y, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [px, py] of points) {
    x = Math.min(x, px)
    y = Math.min(y, py)
    x2 = Math.max(x2, px)
    y2 = Math.max(y2, py)
  }
  return { x, y, width: x2 - x, height: y2 - y }
}
