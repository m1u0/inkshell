import type { Element, ElementContent, Root } from 'hast'

const marks = /^[,.;:?!)\]’”]+/
const named = (node: ElementContent | undefined, name: string): node is Element =>
  node?.type === 'element' && Array.isArray(node.properties.className) && node.properties.className.includes(name)

/** Finds the last unbreakable box of a formula. */
function lastBox(formula: Element): Element | undefined {
  const html = formula.children.find((child) => named(child, 'katex-html'))
  return html?.type === 'element' ? (html.children.findLast((child) => named(child, 'base')) as Element | undefined) : undefined
}

/** A formula this short, in TeX characters, always fits on one line of the card. */
const SHORT = 24

const textOf = (node: ElementContent): string => (node.type === 'text' ? node.value : node.type === 'element' ? node.children.map(textOf).join('') : '')

/** The TeX a formula was made from, which KaTeX keeps for copying. */
function source(node: Element): string {
  for (const child of node.children) {
    if (child.type !== 'element') continue
    const found = child.tagName === 'annotation' ? textOf(child) : source(child)
    if (found) return found
  }
  return ''
}

/** Keeps short formulas whole, and moves punctuation into the formula before it, so a comma never starts the next line alone. */
export function settleMath() {
  return function walk(parent: Root | Element): void {
    parent.children.forEach((child, i) => {
      if (child.type !== 'element') return
      if (!named(child, 'katex')) return walk(child)
      if (source(child).length <= SHORT) child.properties.className = ['katex', 'katex-short']
      const next = parent.children[i + 1]
      const found = next?.type === 'text' ? marks.exec(next.value)?.[0] : undefined
      const box = found && lastBox(child)
      if (!box || next?.type !== 'text') return
      next.value = next.value.slice(found.length)
      box.children.push({ type: 'element', tagName: 'span', properties: { className: ['after-math'] }, children: [{ type: 'text', value: found }] })
    })
  }
}
