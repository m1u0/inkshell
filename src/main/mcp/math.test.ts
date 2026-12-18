import { expect, it } from 'vitest'
import { renderContent, renderMath } from './math'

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

it('keeps inline baselines and display sizes across Markdown and math delimiters', () => {
  const runs = renderContent('## **Gain**\n\nFind $x$ in *volts*.\n\n$$x^2$$')
  expect(runs).toContainEqual(expect.objectContaining({ type: 'text', heading: true, bold: true, text: 'Gain' }))
  expect(runs).toContainEqual(expect.objectContaining({ type: 'text', italic: true, text: 'volts' }))
  expect(runs).toContainEqual(expect.objectContaining({ type: 'math', display: false, ...renderMath('x', 20 / 24, false) }))
  const display = { type: 'math', display: true, ...renderMath('x^2') }
  expect(runs.at(-1)).toEqual(display)
  expect(renderContent('$$\nx^2\n$$')).toEqual([display])
  expect(renderContent('$$x^2$$')).toEqual([display])
  expect(renderContent('> $$\n> x^2\n> $$')).toEqual([display])
  expect(renderContent('$$x^2\n$$')).toEqual([display])
})

it('rejects external assets and malformed math anywhere in a placement', () => {
  expect(() => renderContent('Good $x$, bad $\\badcommand$')).toThrow()
  expect(() => renderContent('![photo](https://example.org)')).toThrow()
  expect(() => renderContent('<script>alert(1)</script>')).toThrow()
  expect(() => renderContent('---')).toThrow()
  expect(() => renderContent('The answer is \boxed{4}')).toThrow('Invalid character')
  expect(() => renderContent('$$\nx^2')).toThrow('Close display math')
})
