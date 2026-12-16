import type { ReactNode } from 'react'

interface Props {
  children: ReactNode
  action?: string
  onAction?(): void
  /** A short technical reason, kept quiet. */
  detail?: string
}

/** A plain sentence from the app itself, with at most one thing to press. */
export function CardNote({ children, action, onAction, detail }: Props) {
  return (
    <div className="note">
      <p>{children}</p>
      {detail && <p className="note-detail">{detail}</p>}
      {action && (
        <button className="button note-action" onClick={onAction}>
          {action}
        </button>
      )}
    </div>
  )
}
