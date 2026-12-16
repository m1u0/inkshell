import { expect, test } from 'vitest'
import { when } from './when'

const now = new Date(2026, 11, 16, 9, 0).getTime()
test.each([
  [new Date(2026, 11, 16, 8, 59, 30), 'Just now'],
  [new Date(2026, 11, 16, 1, 0), 'Today'],
  [new Date(2026, 11, 15, 23, 59), 'Yesterday'],
  [new Date(2026, 11, 13, 12, 0), 'Sunday'],
  [new Date(2026, 11, 3, 12, 0), '3 December'],
  [new Date(2025, 11, 3, 12, 0), '3 December 2025']
])('%s is %s', (time, words) => expect(when(time.getTime(), now)).toBe(words))
