import { useCallback, useEffect, useRef, useState } from 'react'
import type { Activity, Message, Notebook, TurnRequest, TutorErrorKind } from '../shared/types'
import { amount } from './styles/tokens'

/** What can stand between a question and its answer. The last two never reach main. */
export type Trouble =
  | TutorErrorKind
  /** The message was not accepted, so it is not saved either. */
  | 'unsent'
  /** The app closed, or the student stopped the tutor, before there was an answer. */
  | 'unanswered'

type Turn = Omit<TurnRequest, 'notebookId' | 'turnId' | 'text'>

/** The tutor's first words in an empty notebook. Shown, never saved or sent. */
const OPENING: Message = { id: 'opening', author: 'tutor', text: 'What are you working on?', createdAt: 0 }

const STARTING: Activity = { kind: 'starting', about: null }

interface Live {
  turnId: string
  /** The reply as it has arrived. */
  text: string
  activity: Activity
  /** Set when the reply is complete. It is kept until the words have finished appearing. */
  done: Message | null
  error: Trouble | null
}

export interface Conversation {
  /** The one message on the card. */
  shown: Message
  /** The shown message is an earlier one. */
  isPast: boolean
  /** What the tutor is doing, from the moment it is asked until it starts answering. */
  activity: Activity | null
  isBusy: boolean
  error: Trouble | null
  send(text: string, turn: Turn): void
  retry(turn: Turn): void
  cancel(): void
  /** Walks back (1) and forward (-1) through the messages. */
  back(by: number): void
  isOldest: boolean
}

/**
 * One notebook's messages and the turn in progress.
 * The reply is held back until the pen rests, then appears a word at a time.
 */
export function useConversation(notebook: Notebook, penRests: () => Promise<void>): Conversation {
  const { id: notebookId } = notebook
  const [messages, setMessages] = useState<Message[]>(() => (notebook.messages.length ? notebook.messages : [OPENING]))
  const [live, setLive] = useState<Live | null>(() => resume(notebook))
  const [words, setWords] = useState(0)
  const [ago, setAgo] = useState(0)
  const may = useRef(false)
  const asked = useRef<{ turnId: string; text: string } | null>(null)
  if (!asked.current) {
    const last = notebook.messages.at(-1)
    if (last?.author === 'student') asked.current = { turnId: last.id, text: last.text }
  }

  useEffect(
    () =>
      window.inkshell.tutor.onEvent((event) => {
        if (event.notebookId !== notebookId) return
        setLive((now) => {
          if (now?.turnId !== event.turnId) return now
          if (event.type === 'activity') return { ...now, activity: event.activity }
          if (event.type === 'text') return { ...now, text: event.text }
          if (event.type === 'error') return { ...now, text: '', error: event.error.kind }
          if (event.type === 'cancelled' && !event.message) return null
          return { ...now, text: event.message!.text, done: event.message }
        })
      }),
    [notebookId]
  )

  // Never talk over a moving pen: wait for it once, at the start of the reply.
  const arrived = live ? (live.done ? live.text : settled(live.text)) : ''
  const total = pieces(arrived).length
  const started = total > 0
  useEffect(() => {
    if (!started) return
    let on = true
    let timer = 0
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    void (may.current ? Promise.resolve() : penRests()).then(() => {
      if (!on) return
      may.current = true
      const show = () => setWords((shown) => (still ? total : Math.min(total, shown + Math.max(1, Math.round((total - shown) / 24)))))
      show()
      timer = window.setInterval(show, amount('--t-word'))
    })
    return () => {
      on = false
      clearInterval(timer)
    }
  }, [started, total, penRests])

  // The last word is out: the reply joins the conversation.
  useEffect(() => {
    if (!live?.done || words < total) return
    const { done } = live
    setMessages((all) => [...all, done])
    setLive(null)
    setWords(0)
  }, [live, words, total])

  const start = useCallback(
    (turnId: string, text: string, turn: Turn) => {
      asked.current = { turnId, text }
      may.current = false
      setWords(0)
      setAgo(0)
      setLive({ turnId, text: '', activity: STARTING, done: null, error: null })
      window.inkshell.tutor
        .send({ turnId, notebookId, text, ...turn })
        .catch((reason: unknown) => {
          console.error('The turn could not start.', reason)
          setLive((now) => (now?.turnId === turnId ? { ...now, error: 'unsent' } : now))
        })
    },
    [notebookId]
  )

  const send = useCallback(
    (text: string, turn: Turn) => {
      const turnId = crypto.randomUUID()
      setMessages((all) => [...all, { id: turnId, author: 'student', text, createdAt: Date.now() }])
      start(turnId, text, turn)
    },
    [start]
  )

  const retry = useCallback((turn: Turn) => asked.current && start(asked.current.turnId, asked.current.text, turn), [start])

  const cancel = useCallback(() => {
    if (live && !live.done && !live.error) void window.inkshell.tutor.cancel(live.turnId)
  }, [live])

  const answer: Message | null = live && words > 0 ? { id: `${live.turnId}-reply`, author: 'tutor', text: pieces(arrived).slice(0, words).join(''), createdAt: 0 } : null
  const all = answer ? [...messages, answer] : messages
  const index = Math.max(0, all.length - 1 - ago)

  const back = useCallback((by: number) => setAgo((now) => Math.max(0, Math.min(all.length - 1, now + by))), [all.length])

  return {
    shown: all[index]!,
    isPast: ago > 0,
    activity: live && !live.error && !answer ? live.activity : null,
    isBusy: !!live && !live.error,
    error: live?.error ?? null,
    send,
    retry,
    cancel,
    back,
    isOldest: index === 0
  }
}

/** Picks up a turn that kept running in the background, or one that was cut off by quitting. */
function resume(notebook: Notebook): Live | null {
  if (notebook.activeTurn) return { ...notebook.activeTurn, done: null, error: null }
  const last = notebook.messages.at(-1)
  return last?.author === 'student' ? { turnId: last.id, text: '', activity: STARTING, done: null, error: 'unanswered' } : null
}

/** What can be shown of a reply that is still arriving: everything before a formula that has not closed yet. */
export const settled = (text: string): string => ((text.match(/\$/g)?.length ?? 0) % 2 ? text.slice(0, text.lastIndexOf('$')) : text)

/** Words with the space after them. Math stays whole, so half a formula never flashes by. */
export const pieces = (text: string): string[] => text.match(/\s*(?:\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\S)(?:\$[^$\n]+\$|[^\s$])*\s*/g) ?? []
