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
  /** 'pause': counting down. 'due': should go as soon as it can. */
  const [sending, setSending] = useState<'pause' | 'due' | null>(null)
  const latest = useRef({ ...options, draft })
  useLayoutEffect(() => {
    latest.current = { ...options, draft }
  })
  useEffect(() => void latest.current.onDraft(draft), [draft])
  const timer = useRef(0)

  const countDown = useCallback(() => {
    clearTimeout(timer.current)
    setSending('pause')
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

  const restart = useCallback(() => setSending((now) => (now === 'pause' ? (countDown(), now) : now)), [countDown])

  useEffect(() => {
    if (sending !== 'due' || !options.canSend) return
    const text = latest.current.draft.trim()
    clear()
    if (text) latest.current.onSend(text)
  }, [sending, options.canSend, clear])

  useEffect(() => () => clearTimeout(timer.current), [])

  return { draft, change, hold, send, restart, clear }
}
