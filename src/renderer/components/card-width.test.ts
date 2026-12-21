import { expect, test } from 'vitest'
import { settled } from '../conversation'
import { isLong } from './card-width'

const usual = 'That sign is the whole problem. You moved $v_C/R$ across the equals sign on line 2, and it kept the sign it had before. If you carry the change down through the algebra, where does the pole land, and does the step response still grow?'

const formulas = String.raw`Start from the loop, with $i = C\,\frac{dv}{dt}$:

$$
RC\,\frac{dv}{dt} + v = v_{in}(t)
$$

Take the transform of both sides, with nothing on the plates before:

$$
H(s) = \frac{V_{out}(s)}{V_{in}(s)} = \frac{1}{1 + sRC}
$$

So the pole sits at $s = -\frac{1}{RC}$, and for a unit step

$$
v(t) = \left(1 - e^{-t/RC}\right)u(t)
$$

What is left of it [much later](https://example.com/a/very/long/address/that/nobody/sees)?`

test('a reply of a few sentences is not long', () => {
  expect(isLong('What are you working on?')).toBe(false)
  expect(isLong(usual)).toBe(false)
})

test('a long one is, in any script', () => {
  expect(isLong(`${usual} ${usual} ${usual}`)).toBe(true)
  expect(isLong(`- ${usual}\n`.repeat(3))).toBe(true)
  expect(isLong('电容器放电时电压会怎样变化？'.repeat(18))).toBe(true)
})

test('what would be as tall on a wider card does not count', () => {
  expect(isLong('- One more thing to look at\n'.repeat(20))).toBe(false)
  expect(isLong(formulas)).toBe(false)
  expect(isLong(`${formulas}\n\n${usual} ${usual}`)).toBe(true)
})

test('what makes a formula, and not how it is written, counts', () => {
  expect(isLong(String.raw`Is $\mathrm{\operatorname{Re}\left\{\frac{\alpha}{\beta}\right\}}$ right? `.repeat(6))).toBe(false)
})

test('more words never make a long message short again', () => {
  for (const text of [`${usual}\n\n${formulas}\n\n${usual} ${usual}`, String.raw`${usual} \[ ${'x + '.repeat(200)} \] and \(${'\\frac'.repeat(100)}\) [so](https://example.com/${'long'.repeat(100)}) ${usual} ${usual}`]) {
    let was = false
    for (let i = 0; i <= text.length; i++) {
      const is = isLong(settled(text.slice(0, i)))
      expect(is || !was).toBe(true)
      was = is
    }
    expect(was).toBe(true)
  }
})
