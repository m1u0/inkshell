import { memo, type ReactNode } from 'react'
import type { Activity, Message } from '../../shared/types'
import type { Problem } from '../canvas/study'
import { ActivityLine } from './ActivityLine'
import { MessageText } from './MessageText'

interface Props {
  messages: readonly Message[]
  /** What the tutor is doing about the last message. */
  activity: Activity | null
  /** Something the app has to say. It comes last. */
  note: ReactNode
  problems: Problem[]
  active?: string
  onJump(id: string): void
}

/** The whole conversation: the tutor on the left, the student on the right. */
export function Thread({ messages, activity, note, problems, active, onJump }: Props) {
  const byId = new Map(problems.map(p => [p.id, p]))
  const current = active && byId.get(active)
  const link = (p: Problem, mode: 'current' | 'history') => (
    <button key={p.id} className={'problem-link ' + mode} onClick={() => onJump(p.id)} title={'Show ' + p.name}>
      <span>{p.name}</span>{mode === 'current' ? p.direction : '↗'}
    </button>
  )
  const shortcut = current && current.direction && link(current, 'current')
  return (
    <div className="thread">
      {messages.map((message, i) => {
        const isLast = !note && i === messages.length - 1
        return (
          // A reply keeps its place in the list when the last word has arrived, though not its id.
          <div key={i} className="turn" data-author={message.author} data-last={isLast}>
            <div className="words">
              {isLast && shortcut}
              {message.problems?.map(id => {
                const problem = byId.get(id)
                return problem && link(problem, 'history')
              })}
              <Words message={message} />
            </div>
            {isLast && activity && <ActivityLine activity={activity} />}
          </div>
        )
      })}
      {note && (
        <div className="turn" data-last="true">
          <div className="words">{shortcut}{note}</div>
        </div>
      )}
    </div>
  )
}

const Words = memo(({ message: { author, text } }: { message: Message }) => (author === 'tutor' ? <MessageText text={text} /> : <p className="said">{text || <em>Shared board work</em>}</p>))
