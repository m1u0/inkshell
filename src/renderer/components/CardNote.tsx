import type { ReactNode } from 'react'

interface Props {
  children: ReactNode
  actions?: { label: string; press(): void }[]
  /** A short technical reason, kept quiet. */
  detail?: string
}

/** A plain sentence from the app itself, and what can be done about it. */
export function CardNote({ children, actions = [], detail }: Props) {
  return (
    <div className="note">
      <p>{children}</p>
      {detail && <p className="note-detail">{detail}</p>}
      {actions.map(({ label, press }) => (
        <button key={label} className="button note-action" onClick={press}>
          {label}
        </button>
      ))}
    </div>
  )
}
