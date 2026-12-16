import { expect, it } from 'vitest'
import { renderMath } from './math'

it('outputs independent paths at 24 board units per em', () => {
  const first = renderMath('x^2')
  const second = renderMath('x^2', 2)
  expect(first.svg).toMatch(/^<svg/)
  expect(first.svg).toContain('<path')
  expect(first.svg).toContain('#1E222B')
  expect(first.svg).not.toMatch(/href|currentColor|<use|<image/)
  expect(first.height).toBeGreaterThan(15)
  expect(first.height).toBeLessThan(30)
  expect(second.width).toBeCloseTo(first.width * 2)
  expect(renderMath(String.raw`\frac{1}{RC}\int_0^t e^{-u}du`).svg).toContain('viewBox')
})
it.each(['', '\\badcommand', 'x_{', '\\href{http://example.com}{x}', '\\frac{1}'])('rejects %s', (input) => {
  expect(() => renderMath(input)).toThrow()
})
