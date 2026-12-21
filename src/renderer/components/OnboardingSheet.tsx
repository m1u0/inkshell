import type { Provider, TutorStatus } from '../../shared/types'
import { CardNote } from './CardNote'

const NAMES: Record<Provider, string> = { antigravity: 'Antigravity', claude: 'Claude Code' }
const get = (provider: Provider) => ({
  label: `Get ${NAMES[provider]}`,
  press: () => void window.open(provider === 'claude' ? 'https://github.com/m1u0/inkshell#setup' : 'https://antigravity.google/download')
})

/** What the card says when the tutor cannot be reached yet. The board works all the same. */
export function OnboardingSheet({ status }: { status: Exclude<TutorStatus, { state: 'ready' | 'checking' }> }) {
  const { tutor } = window.inkshell
  const name = NAMES[status.provider]
  switch (status.state) {
    case 'missing':
      return status.provider === 'claude' ? (
        <CardNote actions={[get('claude')]}>
          Claude Code connects through a small adapter. Install <code>claude-agent-acp</code> and come back here. I’ll notice when it’s ready.
        </CardNote>
      ) : (
        <CardNote actions={[get('antigravity'), get('claude')]}>
          Your tutor runs on Antigravity or Claude Code. Set up either one and come back here. I’ll notice when it’s ready.
        </CardNote>
      )
    case 'signed-out':
      return (
        <CardNote actions={[{ label: 'Sign in', press: () => void tutor.signIn() }]}>
          Sign in to {name} to meet your tutor. It opens in your browser and takes a minute. The board is yours in the meantime.
        </CardNote>
      )
    case 'signing-in':
      return (
        <CardNote actions={[{ label: 'Start over', press: () => void tutor.signIn() }]}>
          Finish signing in, in your browser. I’ll notice when you’re done.
        </CardNote>
      )
    case 'broken':
      return (
        <CardNote actions={[{ label: 'Try again', press: () => void tutor.recheck() }]} detail={status.detail}>
          The tutor didn’t start. Updating {name} often fixes it.
        </CardNote>
      )
  }
}
