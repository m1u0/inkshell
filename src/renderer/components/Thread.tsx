import { memo, type ReactNode } from 'react'
import type { Activity, Message } from '../../shared/types'
import { ActivityLine } from './ActivityLine'
import { MessageText } from './MessageText'

interface Props {
  messages: readonly Message[]
  /** What the tutor is doing about the last message. */
  activity: Activity | null
  /** Something the app has to say. It comes last. */
  note: ReactNode
}

/** The whole conversation: the tutor on the left, the student on the right. */
export function Thread({ messages, activity, note }: Props) {
  return (
    <div className="thread">
      {messages.map((message, i) => {
        const isLast = !note && i === messages.length - 1
        return (
          // A reply keeps its place in the list when the last word has arrived, though not its id.
          <div key={i} className="turn" data-author={message.author} data-last={isLast}>
            <div className="words">
              <Words message={message} />
            </div>
            {isLast && activity && <ActivityLine activity={activity} />}
          </div>
        )
      })}
      {note && (
        <div className="turn" data-last="true">
          <div className="words">{note}</div>
        </div>
      )}
    </div>
  )
}

const Words = memo(({ message: { author, text } }: { message: Message }) => (author === 'tutor' ? <MessageText text={text} /> : <p className="said">{text}</p>))
