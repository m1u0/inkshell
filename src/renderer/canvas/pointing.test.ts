import { expect, test } from 'vitest'
import type { Point } from '../../shared/types'
import { insidePolygon, isLoop, thin } from './pointing'

const circle = (radius: number, turn = Math.PI * 2, n = 40): Point[] => Array.from({ length: n + 1 }, (_, i) => [100 + radius * Math.cos((i / n) * turn), 100 + radius * Math.sin((i / n) * turn)])
const inside: Point[] = [[100, 100]]

test('a closed circle around something is pointing', () => {
  expect(isLoop(circle(50), inside)).toBe(true)
  expect(isLoop(circle(50, Math.PI * 1.85), inside)).toBe(true)
})

test('writing is not pointing', () => {
  expect(isLoop(circle(50), [])).toBe(false) // around nothing: a zero, or a circle in a figure
  expect(isLoop(circle(12), inside)).toBe(false) // a letter
  expect(isLoop(circle(50, Math.PI), inside)).toBe(false) // an arc
  expect(isLoop(Array.from({ length: 30 }, (_, i): Point => [i * 10, 100]), inside)).toBe(false) // a line
})

test('knows inside from outside', () => {
  expect(insidePolygon([100, 100], circle(50))).toBe(true)
  expect(insidePolygon([160, 100], circle(50))).toBe(false)
})

test('thins a long path', () => {
  expect(thin(circle(50, Math.PI * 2, 1000), 200).length).toBeLessThanOrEqual(200)
  expect(thin(circle(50), 200)).toHaveLength(41)
})
