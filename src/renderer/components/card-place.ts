import type { CardPlace, Rect } from '../../shared/types'
import { bottom, right } from '../canvas/geometry'

/** The window below the top row, with the margins taken off. The card is measured from its corner. */
type Room = Pick<Rect, 'width' | 'height'>

const clamp = (value: number, high: number): number => Math.max(0, Math.min(high, value))

/** Follows the pointer, and stops at the edges of the room. Letting it run into an edge is how it lines up with one. */
export const moved = (card: Rect, dx: number, dy: number, room: Room): Rect => ({
  ...card,
  x: clamp(card.x + dx, room.width - card.width),
  y: clamp(card.y + dy, room.height - card.height)
})

/** The same card at another size. What it rests against stays still, as on the screen. */
export const resized = (card: Rect, { width, height }: Room, { side, y }: CardPlace): Rect => ({
  x: side === 'right' ? right(card) - width : card.x,
  y: y === null ? bottom(card) - height : card.y,
  width,
  height
})

/** How to remember where the card is. One that rests on the bottom edge stays there and grows upward. */
export function placeOf(card: Rect, room: Room): CardPlace {
  const toRight = room.width - right(card)
  return { side: card.x <= toRight ? 'left' : 'right', x: Math.min(card.x, toRight), y: bottom(card) >= room.height ? null : card.y }
}
