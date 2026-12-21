import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

interface Options {
  /** Words left here before, when the student comes back to a notebook. */
  initial: string
  /** Every change, so the words can be kept. */
  onDraft(text: string): void
  /** False while the tutor is busy or unreachable. A reply that is due then waits. */
  canSend: boolean
  canCheck?: boolean
  isInking(): boolean
  onSend(text: string): void
  /** Words are arriving, so the box must be in sight. */
  onWords(): void
  /** The first words of a reply, or the first after it was cleared. */
  onBegin(): void
}

export interface Reply {
  draft: string
  /** Deleting the last character is still a text edit until the next stroke or send. */
  editing: boolean
  /** Sent by the student, and goes as soon as the tutor can take it. */
  isDue: boolean
  change(text: string): void
  /** Takes back a send that has not gone yet. */
  hold(): void
  /** Sends now, or as soon as the tutor can take it. */
  send(): void
  /** The pen touched the board. */
  touched(): void
  clear(): void
}

/** The student's unsent words. Typed, pasted or dictated, they wait for Return or the button. */
export function useReply(options: Options): Reply {
  const [editing, setEditing] = useState(!!options.initial)
  const [draft, setDraft] = useState(options.initial)
  const [isDue, setDue] = useState(false)
  const latest = useRef({ ...options, draft })
  useLayoutEffect(() => {
    latest.current = { ...options, draft }
  })
  useEffect(() => void latest.current.onDraft(draft), [draft])

  const hold = useCallback(() => setDue(false), [])

  const change = useCallback((text: string) => {
    const before = latest.current.draft
    setEditing(true)
    setDue(false)
    setDraft(text)
    latest.current.onWords()
    if (!before.trim() && text.trim()) latest.current.onBegin()
  }, [])

  const clear = useCallback(() => {
    setDue(false)
    setEditing(false)
    setDraft('')
  }, [])

  const send = useCallback(() => {
    const now = latest.current
    if (now.draft.trim()) return setDue(true)
    // A deliberate check never queues behind another reply.
    if (now.canSend && now.canCheck && !now.isInking()) {
      clear()
      now.onSend('')
    }
  }, [clear])

  const touched = useCallback(() => {
    if (!latest.current.draft) setEditing(false)
  }, [])

  useEffect(() => {
    if (!isDue || !options.canSend) return
    let timer = 0
    const go = () => {
      // The tutor should see the whole of a stroke that is being drawn.
      if (latest.current.isInking()) {
        timer = window.setTimeout(go, 50)
        return
      }
      const text = latest.current.draft.trim()
      clear()
      if (text) latest.current.onSend(text)
    }
    go()
    return () => clearTimeout(timer)
  }, [isDue, options.canSend, clear])

  return { draft, editing, isDue, change, hold, send, touched, clear }
}
