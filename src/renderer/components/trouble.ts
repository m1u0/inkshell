import type { Trouble } from '../conversation'

/** What went wrong, said once and plainly. The student's words are always kept. */
export const TROUBLE: Record<Trouble, string> = {
  offline: 'I can’t reach the tutor. Check your connection. What you said is saved.',
  limit: 'Your tutor’s usage limit is used up for now. What you said is saved, so try again later.',
  'signed-out': 'Your tutor is signed out. Sign in again and I’ll pick up where we were.',
  crashed: 'The last answer was cut off. What you said is saved.',
  timeout: 'That took too long. What you said is saved.',
  unknown: 'That didn’t go through. What you said is saved.',
  unsent: 'That didn’t go through. Try again in a moment.',
  unanswered: 'This one was never answered. Shall we try again?'
}
