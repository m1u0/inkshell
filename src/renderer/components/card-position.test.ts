import { expect, test } from 'vitest'
import { distanceTo } from '../canvas/geometry'
import { awayFrom, type Frame, nearestSlot, slotRect, stepAside } from './card-position'

const frame: Frame = { width: 1440, height: 900, cardWidth: 348, edge: 14, rowBottom: 42 }
const empty = () => 0

test('moves away from the pen', () => {
  const to = stepAside('lt', 200, frame, awayFrom(200, 150), empty)
  expect(distanceTo(slotRect(to, 200, frame), 200, 150)).toBeGreaterThanOrEqual(150)
})

test('prefers empty paper', () => {
  const leftIsFull = (area: { x: number }) => (area.x < 700 ? 40 : 0)
  expect(stepAside('lt', 200, frame, awayFrom(200, 150), leftIsFull)).toMatch(/^r/)
})

test('would rather cover work than sit under the pen', () => {
  const onlyTopRightIsEmpty = (area: { x: number; y: number }) => (area.x > 700 && area.y < 100 ? 0 : 50)
  expect(stepAside('lt', 200, frame, awayFrom(1300, 100), onlyTopRightIsEmpty)).not.toBe('rt')
})

test('always stays in a small window', () => {
  const small = { ...frame, width: 720, height: 480 }
  for (const slot of ['lt', 'lm', 'lb', 'rt', 'rm', 'rb'] as const) {
    const r = slotRect(slot, 290, small)
    expect(r.y).toBeGreaterThanOrEqual(14)
    expect(r.y + r.height).toBeLessThanOrEqual(480)
  }
})

test('settles where it was dropped', () => {
  expect(nearestSlot({ x: 1000, y: 700, width: 348, height: 150 }, frame)).toBe('rb')
  expect(nearestSlot({ x: 20, y: 380, width: 348, height: 150 }, frame)).toBe('lm')
})
