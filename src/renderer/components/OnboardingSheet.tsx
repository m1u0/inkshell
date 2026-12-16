import type { TutorStatus } from '../../shared/types'
import { CardNote } from './CardNote'

const DOWNLOAD = 'https://antigravity.google/download'

/** What the card says when the tutor cannot be reached yet. The board works all the same. */
export function OnboardingSheet({ status }: { status: Exclude<TutorStatus, { state: 'ready' | 'checking' }> }) {
  const { tutor } = window.inkshell
  switch (status.state) {
    case 'missing':
      return (
        <CardNote action="Get Antigravity" onAction={() => window.open(DOWNLOAD)}>
          Your tutor runs on Antigravity, an app from Google. Install it and come back here. I’ll notice when it’s ready.
        </CardNote>
      )
    case 'signed-out':
      return (
        <CardNote action="Sign in" onAction={() => void tutor.signIn()}>
          Sign in to Antigravity to meet your tutor. It opens in your browser and takes a minute. The board is yours in the meantime.
        </CardNote>
      )
    case 'signing-in':
      return <CardNote>Finish signing in, in your browser. I’ll notice when you’re done.</CardNote>
    case 'broken':
      return (
        <CardNote action="Try again" onAction={() => void tutor.recheck()} detail={status.detail}>
          The tutor didn’t start. Updating Antigravity often fixes it.
        </CardNote>
      )
  }
}
