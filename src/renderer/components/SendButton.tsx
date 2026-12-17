import type { Reply } from '../input/reply'
import { SendIcon, StopIcon } from './icons'

interface Props {
  reply: Reply
  /** The tutor is at work. */
  isBusy: boolean
  onStop(): void
}

/** One button for what can be done now: send the words, or stop the tutor. A ring runs out when spoken words are about to send themselves. */
export function SendButton({ reply, isBusy, onStop }: Props) {
  const hasWords = !!reply.draft.trim()
  if (isBusy && (!hasWords || reply.isDue)) {
    return (
      <button className="send" data-ready="true" onClick={onStop} aria-label="Stop" title="Stop  esc">
        <StopIcon />
      </button>
    )
  }
  return (
    <button className="send" data-ready={hasWords} data-leaving={reply.leaving !== null} onClick={reply.send} aria-label="Send" aria-disabled={!hasWords} title="Send  ⏎">
      <SendIcon />
      {reply.leaving !== null && (
        <svg key={reply.leaving} className="send-ring" viewBox="0 0 28 28" aria-hidden="true">
          <circle cx="14" cy="14" r="13" pathLength="1" />
        </svg>
      )}
    </button>
  )
}
