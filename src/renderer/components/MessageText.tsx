import { memo } from 'react'
import Markdown from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import remarkMath from 'remark-math'
import 'katex/dist/katex.min.css'
import { settleMath } from './settle-math'

/** Models sometimes write \(…\) and \[…\] for math. */
const dollars = (text: string): string => text.replace(/\\\((.+?)\\\)/g, (_, tex) => `$${tex}$`).replace(/\\\[([\s\S]+?)\\\]/g, (_, tex) => `$$${tex}$$`)

/** The tutor's words, with math. Memoized on its own so streaming text never redraws anything else. */
export const MessageText = memo(function MessageText({ text }: { text: string }) {
  return (
    <Markdown
      remarkPlugins={[remarkMath]}
      rehypePlugins={[[rehypeKatex, { output: 'htmlAndMathml', strict: false, errorColor: 'currentColor' }], settleMath]}
      components={{ a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a> }}
      disallowedElements={['img', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'hr', 'blockquote', 'pre']}
      unwrapDisallowed
    >
      {dollars(text)}
    </Markdown>
  )
})
