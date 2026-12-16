import { expect, test } from 'vitest'
import type { Rect } from '../../shared/types'
import { insidePolygon } from './pointing'
import { ring, underline } from './highlight'

test.each<[string, Rect]>([
  ['a tall term', { x: 10, y: 10, width: 40, height: 120 }],
  ['a wide line', { x: 10, y: 10, width: 400, height: 30 }],
  ['one symbol', { x: 10, y: 10, width: 20, height: 20 }]
])('the ring goes around %s without touching its sides', (_, term) => {
  const path = ring(term)
  const { x, y, width, height } = term
  for (const point of [[x, y + height / 2], [x + width, y + height / 2], [x + width / 2, y], [x + width / 2, y + height]] as const) {
    expect(insidePolygon([...point], path)).toBe(true)
  }
})

test('the underline stays under the term', () => {
  for (const [, y] of underline({ x: 0, y: 0, width: 100, height: 20 })) expect(y).toBeGreaterThan(20)
})
