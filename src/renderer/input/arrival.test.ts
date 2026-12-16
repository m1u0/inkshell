import { expect, test } from 'vitest'
import { arrivedAtOnce, spaced } from './arrival'

test('tells dictation from typing', () => {
  expect(arrivedAtOnce('', 'It settles at minus one volt.', false)).toBe(true)
  expect(arrivedAtOnce('It settle', 'It settles', false)).toBe(false)
  expect(arrivedAtOnce('It', 'It ', false)).toBe(false)
  expect(arrivedAtOnce('', 'Yes', true)).toBe(true)
})

test('puts a space between two pieces only when one is needed', () => {
  expect(spaced('', 'Yes')).toBe('Yes')
  expect(spaced('Yes', 'because')).toBe(' because')
  expect(spaced('Yes ', 'because')).toBe('because')
  expect(spaced('Yes', ', because')).toBe(', because')
})
