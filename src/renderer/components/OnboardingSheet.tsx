import { type ReactNode, useEffect, useState } from 'react'
import { INSTALL, NAMES } from '../../shared/install'
import type { Provider, TutorStatus } from '../../shared/types'
import { CardNote } from './CardNote'

const PROVIDERS = Object.keys(NAMES) as Provider[]

/** One line for Terminal, and a button that copies it. */
function Command({ provider }: { provider: Provider }) {
  const [isCopied, setCopied] = useState(false)
  useEffect(() => {
    if (!isCopied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [isCopied])
  const copy = () => void window.inkshell.tutor.copyInstall(provider).then(() => setCopied(true))
  return (
    <div className="note-command">
      <span>{NAMES[provider]}</span>
      <button className="button note-copy" onClick={copy} aria-label={`Copy the command for ${NAMES[provider]}`}>
        {isCopied ? 'Copied' : 'Copy'}
      </button>
      <code>{INSTALL[provider]}</code>
    </div>
  )
}

const Install = ({ providers, children }: { providers: Provider[]; children: ReactNode }) => (
  <CardNote tools={providers.map((provider) => <Command key={provider} provider={provider} />)} detail="It has to be the version for Terminal, even if you have the desktop app.">
    {children} in Terminal, then come back here. I’ll notice when it’s ready.
  </CardNote>
)

/** What the card says when the tutor cannot be reached yet. The board works all the same. */
export function OnboardingSheet({ status }: { status: Exclude<TutorStatus, { state: 'ready' | 'checking' }> }) {
  const { tutor } = window.inkshell
  if (status.state === 'choose')
    return status.isInstalled ? (
      <CardNote actions={PROVIDERS.map((provider) => ({ label: NAMES[provider], press: () => void tutor.choose(provider) }))}>
        You have both Antigravity and Claude Code. Which one should be your tutor? You can switch at any time in the Tutor menu.
      </CardNote>
    ) : (
      <Install providers={PROVIDERS}>Your tutor runs on Antigravity or Claude Code. Run the command for either one</Install>
    )
  const name = NAMES[status.provider]
  switch (status.state) {
    case 'missing':
      return <Install providers={[status.provider]}>{status.isOld ? `Your ${name} is too old for Inkshell. Update it with this command` : `${name} isn’t installed yet. Run this command`}</Install>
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
