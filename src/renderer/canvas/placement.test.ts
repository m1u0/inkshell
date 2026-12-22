import { expect, test } from 'vitest'
import type { Placement, Rect } from '../../shared/types'
import { contains, overlaps } from './geometry'
import { findSpot, type Room } from './placement'

const view: Rect = { x: 0, y: 42, width: 1200, height: 758 }
const size = { width: 300, height: 160 }
const work: Rect = { x: 400, y: 100, width: 300, height: 120 }
const place = (placement: Placement, room: Partial<Room> = {}) => {
  const spot = findSpot(size, placement, { view, marks: [work], card: null, ...room })
  return { ...spot, width: size.width * spot.scale, height: size.height * spot.scale }
}

test('centers a drawing on an empty board', () => {
  expect(place('below_work', { marks: [] })).toMatchObject({ x: 450, y: 341, scale: 1 })
})

test('is in the middle of an empty board, even if it asks for a corner or is too tall to leave writing room', () => {
  expect(place({ x: 80, y: 60 }, { marks: [] })).toMatchObject({ x: 450, y: 341 })
  expect(findSpot({ width: 700, height: 620 }, 'center_viewport', { view, marks: [], card: null }, true)).toMatchObject({ x: 250, scale: 1 })
})

test('goes left of the work only when there is no room on the right', () => {
  const problem: Rect = { x: 450, y: 42, width: 300, height: 758 }
  expect(place('below_work', { marks: [problem] }).x).toBeGreaterThan(750)
  expect(place('below_work', { marks: [{ ...problem, width: 700 }] }).x).toBeLessThan(450)
})

test('goes exactly where the tutor says, even over work, unless the card would hide it', () => {
  const card: Rect = { x: 14, y: 42, width: 340, height: 250 }
  expect(place({ x: 420, y: 110 }, { card })).toMatchObject({ x: 420, y: 110, scale: 1 })
  expect(overlaps(place({ x: 80, y: 60 }, { card }), card)).toBe(false)
})

test('goes just below the work, on the same left edge', () => {
  expect(place('below_work')).toMatchObject({ x: 400, y: 268 })
})

test('goes beside the work', () => {
  expect(place('right_of_work')).toMatchObject({ x: 764, y: 100 })
})

test('lands clear of other work and of the card', () => {
  const other: Rect = { x: 380, y: 260, width: 400, height: 200 }
  const card: Rect = { x: 400, y: 480, width: 348, height: 250 }
  const spot = place('below_work', { marks: [work, other], card })
  for (const taken of [work, other, card]) expect(overlaps(spot, taken)).toBe(false)
  expect(contains(view, spot)).toBe(true)
})

test('shrinks a little before it leaves the window', () => {
  const left: Rect = { x: 0, y: 42, width: 900, height: 758 }
  const spot = findSpot({ width: 300, height: 200 }, 'below_work', { view, marks: [left], card: null })
  expect(spot.scale).toBeLessThan(1)
  expect(spot.x).toBeGreaterThan(900)
})

test('goes below everything when the page is full', () => {
  const page: Rect = { x: 0, y: 42, width: 1200, height: 900 }
  expect(place('center_viewport', { marks: [page] })).toMatchObject({ y: 990, scale: 1 })
})

test('a problem needs a full-size writing area even when its statement alone fits', () => {
  const page = { ...view, y: 340, height: 300 }
  const room = { view, marks: [page], card: null }
  expect(findSpot(size, 'below_work', room).y).toBeLessThan(page.y)
  expect(findSpot(size, 'below_work', room, true)).toEqual({ x: 0, y: 688, scale: 1 })
  const empty = findSpot(size, 'below_work', { ...room, marks: [] }, true)
  expect(empty.y).toBeLessThan(100)
  expect(contains(view, { ...empty, ...size, height: size.height + 300 })).toBe(true)
})
