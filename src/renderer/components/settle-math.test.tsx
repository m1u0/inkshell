import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { MessageText } from './MessageText'

const render = (text: string) => {
  const host = document.createElement('div')
  host.innerHTML = renderToStaticMarkup(<MessageText text={text} />)
  return host
}

test('punctuation after a formula stays with it', () => {
  const host = render('A pole at $s = +1/RC$, which grows.')
  expect(host.querySelector('.base:last-child .after-math')?.textContent).toBe(',')
  expect(host.querySelector('p')?.lastChild?.textContent).toBe(' which grows.')
})

test('short formulas stay on one line, long ones may break', () => {
  expect(render('So $x = 2$.').querySelector('.katex-short')).not.toBeNull()
  expect(render('So $a + b + c + d + e + f + g + h + i + j$.').querySelector('.katex-short')).toBeNull()
})

test('reads math written with backslash brackets', () => {
  expect(render('Try \\(x^2\\) now').querySelector('.katex')).not.toBeNull()
})
