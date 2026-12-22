import { memo, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import { hideMath, readTutor } from '../../shared/markdown'
import { settleMath } from './settle-math'

/** In a message, a heading is a line of its own and not a bigger one. */
const Heading = ({ children }: { children?: ReactNode }) => <p><strong>{children}</strong></p>
const headings = { h1: Heading, h2: Heading, h3: Heading, h4: Heading, h5: Heading, h6: Heading }

/** The tutor's words, with math. Memoized on its own so streaming text never redraws anything else. */
export const MessageText = memo(function MessageText({ text }: { text: string }) {
  return (
    <Markdown
      remarkPlugins={[readTutor]}
      rehypePlugins={[[rehypeKatex, { output: 'htmlAndMathml', strict: false, errorColor: 'currentColor' }], settleMath]}
      components={{ ...headings, a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a> }}
      disallowedElements={['img', 'hr', 'blockquote']}
      unwrapDisallowed
    >
      {hideMath(text)}
    </Markdown>
  )
})
