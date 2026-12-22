import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { MessageText } from './components/MessageText'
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

test('nothing appears half-written, and nothing shown is taken back', () => {
  const reply = 'A has **\\$6,664** and B **$6,662**, as $1.004^{12} \\approx 1.049$ and \\(b < 1\\).\n\n| Year | $A$ |\n|---|---|\n| 1 | $5 |\n\nSee [this](https://example.com) or `a $ b`: $$x$$ It costs $5 a month.'
  const host = document.createElement('div')
  let before = ''
  for (let i = 1; i <= reply.length; i++) {
    const arrived = settled(reply.slice(0, i))
    expect(arrived.startsWith(before)).toBe(true)
    before = arrived
    const words = pieces(arrived)
    host.innerHTML = renderToStaticMarkup(createElement(MessageText, { text: words.slice(0, -1).join('') }))
    for (const element of host.querySelectorAll('.katex, code')) element.remove()
    expect(host.textContent).not.toMatch(/[*|\\[]|\$(?!\d)/)
  }
})
