import type { Literal, Nodes, PhrasingContent, Root } from 'mdast'
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table'
import { gfmTable } from 'micromark-extension-gfm-table'
import type { Processor } from 'unified'

/** How the tutor's Markdown is read, on the card and on the board alike. */

export interface Formula extends Literal {
  type: 'formula'
  display: boolean
}
declare module 'mdast' {
  interface PhrasingContentMap {
    formula: Formula
  }
  interface RootContentMap {
    formula: Formula
  }
}

export const FENCE = /`{3,}[^]*?(?:`{3,}|$)/.source
const SPAN = /(?<!`)(?:`(?!`)(?:(?!\n\s*\n)[^`])+`|``(?!`)(?:(?!\n\s*\n)[^])+?``)(?!`)/.source
/** Anything on the way to the closing dollar of an inline formula. It never runs into the next paragraph. */
const TEX = /(?:\\[^]|[^$\\\n]|\n(?!\s*\n))/.source
/**
 * Four ways to write a formula. `$5 and $10` is money: a formula that starts with a digit does not end in a space,
 * nor right before another digit.
 */
const math = (group: '(' | '(?:') =>
  [
    `\\$\\$${group}[^]+?)\\$\\$`,
    `\\\\\\[${group}[^]+?)\\\\\\]`,
    `\\\\\\(${group}[^]+?)\\\\\\)`,
    `\\$${group}(?!\\d)${TEX}+)\\$`,
    `\\$${group}\\d${TEX}*)(?<!\\s)\\$(?!\\d)`
  ].join('|')
/** An escaped sign is only itself, except where it opens a formula. */
const ESCAPE = /\\[^([]/.source
const ANY = new RegExp([FENCE, SPAN, ESCAPE, math('(')].join('|'), 'g')

/** The head of a table and the line under it. Without both there is no table. */
export const HEAD = /(?<=^|\n)[ \t]*\|[^\n]*\n[ \t]*\|?[ \t]*:?-[-:| \t]*(?=\n|$)/.source
/** What means nothing by halves: a formula, a stretch of code, bold words or a link. */
export const WHOLE = [
  SPAN,
  ESCAPE,
  math('(?:'),
  /\*\*(?=\S)[^*\n]+\*\*/.source,
  /\[[^\]\n]+\]\([^)\s]*\)/.source
].join('|')

// Markdown would take a formula apart: its stars, bars, backslashes and line breaks mean something else there.
// Until the text is parsed, each formula is one long word of letters that mean nothing.
const [INLINE, DISPLAY, END, SHIFT] = ['\ue000', '\ue001', '\ue002', 0xe100]
const hide = (tex: string, display: boolean) =>
  (display ? DISPLAY : INLINE) + tex.trim().replace(/[\n -~]/g, (c) => String.fromCharCode(SHIFT + c.charCodeAt(0))) + END
const show = (word: string) => word.replace(/[\ue100-\ue17f]/g, (c) => String.fromCharCode(c.charCodeAt(0) - SHIFT))

/** The text to parse with `readTutor`, with its formulas put out of the parser's way. */
export function hideMath(text: string): string {
  return text.replace(ANY, (all, ...found: (string | number | undefined)[]) => {
    const [dollars, square, round, letters, digits] = found as (string | undefined)[]
    const tex = dollars ?? square ?? round ?? letters ?? digits
    if (!tex?.trim()) return all
    const at = found.find((value) => typeof value === 'number')!
    // In a quote, every line of the formula starts with the quote's own sign.
    const quoted = /(?:^|\n)[ \t]*>[^\n]*$/.test(text.slice(0, at))
    return hide(quoted ? tex.replace(/\n[ \t]*>/g, '\n') : tex, (dollars ?? square) !== undefined)
  })
}

/** A plugin for remark: tables, formulas, and a new line wherever the tutor started one. */
export function readTutor(this: Processor) {
  const data = this.data() as { micromarkExtensions?: unknown[]; fromMarkdownExtensions?: unknown[] }
  ;(data.micromarkExtensions ??= []).push(gfmTable())
  ;(data.fromMarkdownExtensions ??= []).push(gfmTableFromMarkdown())
  return (tree: Root) => settle(tree)
}

function settle(node: Nodes) {
  if (!('children' in node)) return
  const children = (node.children as Nodes[]).flatMap((child): Nodes[] => {
    if (child.type === 'html' && /^<br\s*\/?>$/i.test(child.value)) return [{ type: 'break' }]
    if (child.type === 'text') return words(child.value)
    settle(child)
    return [child]
  })
  const isDisplay = (child?: Nodes) => child?.type === 'formula' && child.display
  // A displayed formula has a line of its own as it is.
  ;(node as { children: Nodes[] }).children = children.filter(
    (child, i) => child.type !== 'break' || !(isDisplay(children[i - 1]) || isDisplay(children[i + 1]))
  )
}

const words = (text: string) =>
  text.split(/(\n|[\ue000\ue001][^\ue002]*\ue002)/).flatMap((part): PhrasingContent[] => {
    if (!part) return []
    if (part === '\n') return [{ type: 'break' }]
    if (part[0] !== INLINE && part[0] !== DISPLAY) return [{ type: 'text', value: part }]
    const value = show(part.slice(1, -1))
    const display = part[0] === DISPLAY
    // What rehype-katex looks for.
    const className = [display ? 'math-display' : 'math-inline']
    return [{ type: 'formula', value, display, data: { hName: 'span', hProperties: { className }, hChildren: [{ type: 'text', value }] } }]
  })
