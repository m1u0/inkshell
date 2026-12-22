import type { Placement, Rect } from '../../shared/types'
import { bottom, contains, grow, overlaps, right, union } from './geometry'

/** Clear space kept around everything already on the board. */
const PADDING = 28
const STEP = 40
const BELOW = 48
export const WRITING_ROOM = 300
const BESIDE = 64
/** How much a drawing may shrink to stay in view. */
const SCALES = [1, 0.85, 0.7]

export interface Room {
  /** The visible board, minus the top row. */
  view: Rect
  /** Boxes around everything on the board. */
  marks: readonly Rect[]
  /** The card, in board coordinates. It can move, but nothing should arrive underneath it. */
  card: Rect | null
}

interface Spot {
  x: number
  y: number
  scale: number
}

type Size = { width: number; height: number }

/**
 * Finds where a drawing goes. It stays in view whenever there is room, because the board never
 * pans by itself. Only a full page sends it below the work.
 */
export function findSpot(size: Size, placement: Placement, room: Room, problem = false): Spot {
  // The tutor chose the exact spot, even over work. Only the card moves it, because the tutor is never told where that is.
  if (typeof placement === 'object' && room.marks.length && !(room.card && overlaps({ ...size, ...placement }, room.card))) {
    return { ...placement, scale: 1 }
  }
  const view = grow(room.view, -PADDING / 2)
  const inView = room.marks.filter((m) => overlaps(m, room.view))
  const work = union(inView)
  const obstacles = room.marks.map((m) => grow(m, PADDING)).filter((m) => overlaps(m, view))
  if (room.card) obstacles.unshift(grow(room.card, PADDING / 2))
  const clear = (r: Rect): boolean => !obstacles.some((m) => overlaps(m, r))

  // A problem starts a column of handwriting. Never shrink its type to fill a gap.
  for (const scale of problem ? [1] : SCALES) {
    const fit = { width: size.width * scale, height: size.height * scale + (problem ? WRITING_ROOM : 0) }
    const wish = wishFor(placement, fit, room.view, work)
    if (problem && !work && placement === 'below_work') wish.y = view.y + PADDING
    const found = sweep(wish, fit, placement === 'right_of_work' ? 'right' : 'down', (r) => contains(view, r), clear) ?? nearest(wish, fit, view, clear)
    if (found) return { ...found, scale }
  }

  const all = union(room.marks)
  const start = all ? bottom(all) : room.view.y
  const x = work?.x ?? middle(view, size)
  let y = (problem ? Math.max(room.view.y, start) : start) + BELOW
  if (problem && room.card && overlaps({ ...size, x, y }, room.card)) y = bottom(room.card) + PADDING
  return { x, y, scale: 1 }
}

const middle = (view: Rect, { width }: Size) => Math.max(view.x, view.x + (view.width - width) / 2)

function wishFor(placement: Placement, size: Size, view: Rect, work: Rect | null): { x: number; y: number } {
  // With nothing to be beside, even exact coordinates mean nothing.
  if (!work || placement === 'center_viewport') {
    return { x: middle(view, size), y: view.y + (view.height - size.height) / 2 }
  }
  if (typeof placement === 'object') return placement
  if (placement === 'right_of_work') return { x: right(work) + BESIDE, y: Math.max(work.y, view.y + PADDING) }
  return { x: work.x, y: bottom(work) + BELOW }
}

/** Steps away from the work until there is clear paper. */
function sweep(from: { x: number; y: number }, size: Size, way: 'down' | 'right', visible: (r: Rect) => boolean, clear: (r: Rect) => boolean) {
  const spot = { ...from }
  for (;;) {
    const box = { ...spot, ...size }
    if (!visible(box)) return null
    if (clear(box)) return spot
    if (way === 'down') spot.y += STEP
    else spot.x += STEP
  }
}

/** The clear spot in view closest to where it wanted to go. Work goes on to the right, so the left comes last. */
function nearest(wish: { x: number; y: number }, size: Size, view: Rect, clear: (r: Rect) => boolean) {
  let best: { x: number; y: number } | null = null
  let least = Infinity
  // Cap the fallback scan at roughly 80 × 50 positions even at 25% zoom.
  const step = Math.max(STEP / 2, view.width / 80, view.height / 50)
  for (let y = view.y; y + size.height <= bottom(view); y += step) {
    for (let x = view.x; x + size.width <= right(view); x += step) {
      const away = Math.hypot(x - wish.x, y - wish.y) + (x < wish.x - step ? view.width : 0)
      if (away < least && clear({ x, y, ...size })) {
        best = { x, y }
        least = away
      }
    }
  }
  return best
}
