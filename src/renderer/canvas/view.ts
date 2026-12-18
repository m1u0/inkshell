import type { Rect, ZoomAction } from '../../shared/types'
import { bottom, right } from './geometry'

export const MIN_ZOOM = 0.25
export const MAX_ZOOM = 4
const steps = [MIN_ZOOM, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, MAX_ZOOM]

export function nextZoom(value: number, action: ZoomAction) {
  const displayed = Math.round(value * 100) / 100
  if (action === 'zoom-in') return steps.find((step) => step > displayed) ?? MAX_ZOOM
  if (action === 'zoom-out') return steps.findLast((step) => step < displayed) ?? MIN_ZOOM
  return 1
}

type View = { width: number; height: number; scrollX: number; scrollY: number; zoom: { value: number } }

export function viewport({ width, height, scrollX, scrollY, zoom }: View): Rect {
  return { x: -scrollX, y: -scrollY, width: width / zoom.value, height: height / zoom.value }
}

export function screenToBoard(box: Rect, view: View): Rect {
  const { scrollX, scrollY, zoom: { value } } = view
  return { x: box.x / value - scrollX, y: box.y / value - scrollY, width: box.width / value, height: box.height / value }
}

export function boardToScreen(box: Rect, view: View): Rect {
  const { scrollX, scrollY, zoom: { value } } = view
  return { x: (box.x + scrollX) * value, y: (box.y + scrollY) * value, width: box.width * value, height: box.height * value }
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))

/** Keep a stable starting page even when the first mark is a single dot.
 * Leave six rows above and room for a second column. Older work outside
 * that envelope stays reachable. The bottom follows the last line. */
export function boundedScroll(view: View, work: Rect | null) {
  const { width, height, scrollX, scrollY, zoom: { value } } = view
  const side = Math.min(width / 2, 720)
  const w = width / value
  const h = height / value
  // Split the extra space around the starting page when zooming out.
  const extraX = Math.max(0, w - width) / 2
  const left = Math.min(-side - extraX, work ? work.x - 72 : 0)
  const rightEdge = Math.max(width + side + extraX, work ? right(work) + 72 : 0)
  const top = Math.min(-144 - Math.max(0, h - height) / 2, work ? work.y - 120 / value : 0)
  const last = Math.max(height - h, (work ? bottom(work) : height) - 120 / value, 0)
  return { scrollX: clamp(scrollX, w - rightEdge, -left), scrollY: clamp(scrollY, -last, -top) }
}

/** The board point below the pointer stays there as magnification changes. */
export function zoomAt(view: View, requested: number, x: number, y: number) {
  // Individual trackpad events can be much smaller than a percentage point.
  const value = clamp(Math.round(requested * 1e6) / 1e6, MIN_ZOOM, MAX_ZOOM)
  const shift = 1 / value - 1 / view.zoom.value
  return { zoom: { value }, scrollX: view.scrollX + x * shift, scrollY: view.scrollY + y * shift }
}
