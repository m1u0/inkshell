import { useEffect, useRef, useState } from 'react'
import type { NotebookSummary } from '../../shared/types'
import { PlusIcon } from './icons'
import { when } from './when'

interface Props {
  notebooks: readonly NotebookSummary[]
  openId: string
  /** The notebook that was just deleted, while it can still come back. */
  deleted: NotebookSummary | null
  onOpen(id: string): void
  onCreate(): void
  onRename(id: string, title: string): void
  onDelete(notebook: NotebookSummary): void
  onRestore(notebook: NotebookSummary): void
}

/** Every notebook, newest first. Rows keep one height whatever they show. */
export function NotebookMenu({ notebooks, openId, deleted, onOpen, onCreate, onRename, onDelete, onRestore }: Props) {
  const [naming, setNaming] = useState(false)

  return (
    <nav className="card notebook-menu" aria-label="Notebooks">
      <div className="notebook-rows">
        {notebooks.map((notebook) => {
          const isOpen = notebook.id === openId
          return (
            <div key={notebook.id} className="notebook-row" data-open={isOpen}>
              <button className="button notebook-open" onClick={() => onOpen(notebook.id)} aria-current={isOpen}>
                <svg className="notebook-page" viewBox={notebook.preview?.viewBox ?? '0 0 7 5'} aria-hidden="true">
                  {notebook.preview && <path d={notebook.preview.path} />}
                </svg>
                <span className="notebook-words">
                  <span className="notebook-title">{isOpen && naming ? '' : notebook.title}</span>
                  <span className="notebook-when">{isOpen ? '' : when(notebook.updatedAt)}</span>
                </span>
              </button>
              {isOpen && !naming && (
                <div className="notebook-actions">
                  <button className="link" onClick={() => setNaming(true)}>
                    Rename
                  </button>
                  {/* The next notebook slides under the pointer, so a double click must not take it too. */}
                  <button className="link" onClick={(event) => event.detail < 2 && onDelete(notebook)}>
                    Delete
                  </button>
                </div>
              )}
              {isOpen && naming && (
                <NameField
                  title={notebook.title}
                  onDone={(title) => {
                    setNaming(false)
                    if (title && title !== notebook.title) onRename(notebook.id, title)
                  }}
                />
              )}
            </div>
          )
        })}
      </div>
      <button className="button new-notebook" onClick={onCreate}>
        <PlusIcon />
        New notebook
      </button>
      {deleted && (
        <div className="notebook-deleted">
          <span>Deleted “{deleted.title}”</span>
          <button className="link" onClick={() => onRestore(deleted)}>
            Undo
          </button>
        </div>
      )}
    </nav>
  )
}

/** Return or clicking away keeps the new name. Esc keeps the old one. */
function NameField({ title, onDone }: { title: string; onDone(title: string | null): void }) {
  const input = useRef<HTMLInputElement>(null)
  const dropped = useRef(false)
  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])
  return (
    <input
      ref={input}
      className="notebook-name"
      defaultValue={title}
      aria-label="Notebook name"
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key !== 'Enter' && event.key !== 'Escape') return
        dropped.current = event.key === 'Escape'
        event.currentTarget.blur()
      }}
      onBlur={(event) => onDone(dropped.current ? null : event.currentTarget.value.trim())}
    />
  )
}
