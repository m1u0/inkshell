import { expect, test } from 'vitest'
import { pieces, settled } from './conversation'

test('splits a reply into words without losing anything', () => {
  const text = 'That holds.\n\nNow try $s = +1/RC$, then $$\\frac{1}{2}$$ again? It costs $5.'
  expect(pieces(text).join('')).toBe(text)
})

test('keeps a formula in one piece', () => {
  expect(pieces('At $t \\to \\infty$, what?')).toEqual(['At ', '$t \\to \\infty$, ', 'what?'])
})

test('holds back a formula until it closes', () => {
  expect(settled('So $x = 2$ and $\\fra')).toBe('So $x = 2$ and ')
  expect(settled('So $x = 2$ and')).toBe('So $x = 2$ and')
})
