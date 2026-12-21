import type { Reply } from '../input/reply'
import { ReturnIcon, StopIcon } from './icons'

interface Props {
  /** The tutor is there and free. */
  canSend: boolean
  /** There is new work on the board, which can go without any words. */
  canCheck: boolean
  reply: Reply
  /** The tutor is at work. */
  isBusy: boolean
  onStop(): void
}

/** One button for what can be done now: send the words or the new work, or stop the tutor. Nothing goes without it or Return. */
export function SendButton({ canSend, canCheck, reply, isBusy, onStop }: Props) {
  const hasWords = !!reply.draft.trim()
  if (isBusy && (!hasWords || reply.isDue)) {
    return (
      <button className="send" data-ready="true" onClick={onStop} aria-label="Stop" title="Stop  esc">
        <StopIcon />
      </button>
    )
  }
  // Words can also wait for the tutor to finish, but not for one that is not there.
  const isReady = hasWords ? canSend || isBusy : canCheck
  return (
    <button className="send" data-ready={isReady} onClick={reply.send} aria-label="Send" aria-disabled={!isReady} title="Send  ⏎">
      <ReturnIcon />
    </button>
  )
}
