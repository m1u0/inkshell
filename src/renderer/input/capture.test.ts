import { expect, test } from 'vitest'
import { spaced } from './capture'

test('puts a space between two pieces only when one is needed', () => {
  expect(spaced('', 'Yes')).toBe('Yes')
  expect(spaced('Yes', 'because')).toBe(' because')
  expect(spaced('Yes ', 'because')).toBe('because')
  expect(spaced('Yes', ', because')).toBe(', because')
})
