import { expect, test } from 'vitest'
import type { Point } from '../../shared/types'
import { isNearlyStraight, straightLine } from './straighten'

test('a shaky line can be straightened, a curve cannot', () => {
  const line = Array.from({ length: 20 }, (_, i): Point => [i * 10, Math.sin(i) * 4])
  const curve = Array.from({ length: 20 }, (_, i): Point => [i * 10, 60 * Math.sin((i / 19) * Math.PI)])
  expect(isNearlyStraight(line)).toBe(true)
  expect(isNearlyStraight(curve)).toBe(false)
  expect(isNearlyStraight(line.slice(0, 3))).toBe(false)
})

test('nearly level lines become level, others keep their slope', () => {
  expect(straightLine([0, 0], [200, 5]).at(-1)).toEqual([200, 0])
  expect(straightLine([0, 0], [5, 200]).at(-1)).toEqual([0, 200])
  expect(straightLine([0, 0], [100, 60]).at(-1)).toEqual([100, 60])
})
