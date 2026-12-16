import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { expect, test } from 'vitest'
import { crowding, nextLines } from './crowding'

const stroke = (x: number, y: number, updated: number) =>
  ({ type: 'freedraw', x, y, width: 40, height: 20, updated, points: [[0, 0], [20, 20], [40, 0]] }) as unknown as ExcalidrawElement

test('expects the next words after and under the latest line', () => {
  const next = nextLines([stroke(900, 700, 1), stroke(100, 100, 2), stroke(150, 100, 3)])!
  expect(next.x).toBeLessThanOrEqual(100)
  expect(next.y + next.height).toBeGreaterThan(220)
  expect(next.y + next.height).toBeLessThan(700) // older work elsewhere does not count
})

test('covering the next line is worse than covering a few words', () => {
  const ink = [stroke(100, 100, 2), stroke(900, 700, 1)]
  const cost = crowding(ink)
  const under = cost({ x: 80, y: 160, width: 300, height: 100 })
  const onOldWords = cost({ x: 880, y: 680, width: 300, height: 100 })
  expect(under).toBeGreaterThan(onOldWords)
  expect(crowding([])({ x: 0, y: 0, width: 300, height: 100 })).toBe(0)
})
