import type { Rect } from '../../shared/types'
import { distanceTo } from '../canvas/geometry'

/** How far from the pen the card lands. */
const CLEARANCE = 150

export const awayFrom =
  (x: number, y: number) =>
  (card: Rect): boolean =>
    distanceTo(card, x, y) >= CLEARANCE

/** Where the card can rest: left or right; top, middle or bottom. */
export type Slot = `${'l' | 'r'}${'t' | 'm' | 'b'}`

const SLOTS: readonly Slot[] = ['lt', 'lb', 'lm', 'rt', 'rb', 'rm']

export interface Frame {
  width: number
  height: number
  cardWidth: number
  edge: number
  /** Below the title, which shares the left side with the card. */
  rowBottom: number
}

export function slotRect(slot: Slot, cardHeight: number, f: Frame): Rect {
  const x = slot[0] === 'l' ? f.edge : f.width - f.edge - f.cardWidth
  const top = slot[0] === 'l' ? f.rowBottom : f.edge
  const lowest = f.height - f.edge - cardHeight
  const y = slot[1] === 't' ? top : slot[1] === 'b' ? lowest : Math.max(top, Math.min(lowest, Math.round(f.height * 0.367)))
  return { x, y, width: f.cardWidth, height: cardHeight }
}

/**
 * The emptiest spot to move to. `keepsClear` rules a spot out unless there is no other:
 * too close to the pen, or on top of what the tutor just marked. `crowd` says how much it would cover.
 */
export function stepAside(from: Slot, cardHeight: number, f: Frame, keepsClear: (card: Rect) => boolean, crowd: (area: Rect) => number): Slot {
  const score = (slot: Slot): number => {
    const r = slotRect(slot, cardHeight, f)
    return (keepsClear(r) ? 0 : 1e4) + crowd({ x: r.x - 10, y: r.y - 10, width: r.width + 20, height: r.height + 20 }) * 4 + (slot[0] === 'l' ? 0 : 6) + (slot[1] === 'm' ? 3 : 0)
  }
  return SLOTS.filter((slot) => slot !== from)
    .map((slot) => ({ slot, cost: score(slot) }))
    .sort((a, b) => a.cost - b.cost)[0]!.slot
}

/** The slot a dropped card settles into. */
export function nearestSlot(card: Rect, f: Pick<Frame, 'width' | 'height'>): Slot {
  const x = card.x + card.width / 2 < f.width / 2 ? 'l' : 'r'
  const y = (card.y + card.height / 2) / f.height
  return `${x}${y < 0.36 ? 't' : y > 0.64 ? 'b' : 'm'}`
}
