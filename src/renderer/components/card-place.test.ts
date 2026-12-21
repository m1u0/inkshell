import { expect, test } from 'vitest'
import { moved, placeOf, resized } from './card-place'

const room = { width: 1400, height: 800 }
const card = { x: 100, y: 50, width: 350, height: 200 }

test('moves with the pointer and never leaves the window', () => {
  expect(moved(card, 30, -20, room)).toEqual({ ...card, x: 130, y: 30 })
  expect(moved(card, -500, 5000, room)).toEqual({ ...card, x: 0, y: 600 })
})

test('is remembered from the nearer side', () => {
  expect(placeOf(card, room)).toEqual({ side: 'left', x: 100, y: 50 })
  expect(placeOf({ ...card, x: 1040 }, room)).toEqual({ side: 'right', x: 10, y: 50 })
})

test('resting on the bottom is remembered as that', () => {
  expect(placeOf({ ...card, y: 600 }, room).y).toBeNull()
})

test('at another size it stays against what it rests on', () => {
  const wide = { width: 450, height: 150 }
  expect(resized(card, wide, { side: 'left', x: 100, y: 50 })).toEqual({ x: 100, y: 50, ...wide })
  expect(resized(card, wide, { side: 'right', x: 950, y: null })).toEqual({ x: 0, y: 100, ...wide })
})
