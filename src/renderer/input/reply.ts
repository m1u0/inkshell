import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { amount } from '../styles/tokens'
import { arrivedAtOnce } from './arrival'

interface Options {
  /** Words left here before, when the student comes back to a notebook. */
  initial: string
  /** Every change, so the words can be kept. */
  onDraft(text: string): void
  /** False while the tutor is busy or unreachable. A reply that is due then waits. */
  canSend: boolean
  isInking(): boolean
  onSend(text: string): void
  /** Words are arriving, so the box must be in sight. */
  onWords(): void
  /** The first words of a reply, or the first after it was cleared. */
  onBegin(): void
}

export interface Reply {
  draft: string
  /** When the pause began after which it sends itself. Null if it waits for Return. */
  leaving: number | null
  /** It goes as soon as the tutor can take it. */
  isDue: boolean
  /** Text changed in the box. `pasted` is true when it came in through the clipboard. */
  change(text: string, pasted: boolean): void
  /** Stops a spoken reply from sending itself. */
  hold(): void
  /** Sends now, or as soon as the tutor can take it. */
  send(): void
  /** The pen touched the board: give the student the whole pause again. */
  restart(): void
  clear(): void
}

/** The student's unsent words, and when they go. Spoken words send themselves after a pause; typed words wait for Return. */
export function useReply(options: Options): Reply {
  const [draft, setDraft] = useState(options.initial)
  /** A number: counting down since then. 'due': should go as soon as it can. */
  const [sending, setSending] = useState<number | 'due' | null>(null)
  const latest = useRef({ ...options, draft, isLeaving: false })
  useLayoutEffect(() => {
    latest.current = { ...options, draft, isLeaving: sending !== null }
  })
  useEffect(() => void latest.current.onDraft(draft), [draft])
  const timer = useRef(0)

  const countDown = useCallback(() => {
    clearTimeout(timer.current)
    setSending(performance.now())
    timer.current = window.setTimeout(() => (latest.current.isInking() ? countDown() : setSending('due')), amount('--t-send'))
  }, [])

  const hold = useCallback(() => {
    clearTimeout(timer.current)
    setSending(null)
  }, [])

  const change = useCallback(
    (text: string, pasted: boolean) => {
      const before = latest.current.draft
      setDraft(text)
      latest.current.onWords()
      if (!before.trim() && text.trim()) latest.current.onBegin()
      if (text.trim() && arrivedAtOnce(before, text, pasted)) countDown()
      else hold()
    },
    [countDown, hold]
  )

  const send = useCallback(() => {
    if (!latest.current.draft.trim()) return
    clearTimeout(timer.current)
    setSending('due')
  }, [])

  const clear = useCallback(() => {
    hold()
    setDraft('')
  }, [hold])

  const restart = useCallback(() => {
    if (latest.current.isLeaving) countDown()
  }, [countDown])

  useEffect(() => {
    if (sending !== 'due' || !options.canSend) return
    if (latest.current.isInking()) return countDown()
    const text = latest.current.draft.trim()
    clear()
    latest.current.onSend(text)
  }, [sending, options.canSend, clear, countDown])

  useEffect(() => () => clearTimeout(timer.current), [])

  return { draft, leaving: typeof sending === 'number' ? sending : null, isDue: sending === 'due', change, hold, send, restart, clear }
}
