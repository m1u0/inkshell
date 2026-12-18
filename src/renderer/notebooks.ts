import { useCallback, useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import type { Notebook, NotebookSummary } from '../shared/types'

export interface Notebooks {
  list: readonly NotebookSummary[]
  /** Null only for a moment at launch. */
  open: Notebook | null
  title: string
  deleted: NotebookSummary | null
  openNotebook(id: string): Promise<void>
  create(): Promise<void>
  rename(id: string, title: string): Promise<void>
  remove(notebook: NotebookSummary): Promise<void>
  restore(notebook: NotebookSummary): Promise<void>
  forgetDeleted(): void
}

/**
 * The list of notebooks and the one that is open. Save before requesting the next
 * notebook, and once more for anything written while it loaded.
 */
export function useNotebooks(leave: () => Promise<void>): Notebooks {
  const { notebooks } = window.inkshell
  const [list, setList] = useState<readonly NotebookSummary[]>([])
  const [open, setOpen] = useState<Notebook | null>(null)
  const [deleted, setDeleted] = useState<NotebookSummary | null>(null)

  useEffect(() => {
    const stop = notebooks.onChanged(setList)
    void notebooks.openLast().then(setOpen)
    void notebooks.list().then(setList)
    return stop
  }, [notebooks])

  /** If the open board cannot be saved, it stays open. */
  const turnTo = useCallback(
    async (load: () => Promise<Notebook>) => {
      await leave()
      let next = await load()
      // The old desk ignores events for the incoming notebook. Keep its
      // snapshot current until the new desk takes over the subscription.
      const stop = next.activeTurn && window.inkshell.tutor.onEvent((event) => {
        if (event.notebookId !== next.id || event.turnId !== next.activeTurn?.turnId) return
        if (event.type === 'activity') next = { ...next, activeTurn: { ...next.activeTurn, activity: event.activity } }
        else if (event.type === 'text') next = { ...next, activeTurn: { ...next.activeTurn, text: event.text } }
        else {
          const messages = event.type !== 'error' && event.message ? [...next.messages, event.message] : next.messages
          next = { ...next, activeTurn: null, messages, ...(event.type === 'done' && { seenInk: event.seenInk }) }
        }
      })
      try {
        await leave()
      } catch (reason) {
        if (open) await notebooks.open(open.id)
        throw reason
      } finally {
        stop?.()
      }
      flushSync(() => setOpen(next))
    },
    [notebooks, open, leave]
  )

  const openNotebook = useCallback(
    async (id: string) => {
      if (id !== open?.id) await turnTo(() => notebooks.open(id))
    },
    [notebooks, open?.id, turnTo]
  )

  const create = useCallback(async () => {
    await turnTo(() => notebooks.create())
    setDeleted(null)
  }, [notebooks, turnTo])

  const remove = useCallback(
    async (notebook: NotebookSummary) => {
      await leave()
      await notebooks.remove(notebook.id)
      setDeleted(notebook)
      const [next] = await notebooks.list()
      if (next) {
        const book = await notebooks.open(next.id)
        flushSync(() => setOpen(book))
      }
    },
    [notebooks, leave]
  )

  const restore = useCallback(
    async (notebook: NotebookSummary) => {
      await notebooks.restore(notebook.id)
      await turnTo(() => notebooks.open(notebook.id))
      setDeleted(null)
    },
    [notebooks, turnTo]
  )

  const rename = useCallback(async (id: string, title: string) => void (await notebooks.rename({ notebookId: id, title })), [notebooks])
  const forgetDeleted = useCallback(() => setDeleted(null), [])

  const title = list.find((notebook) => notebook.id === open?.id)?.title ?? open?.title ?? ''
  return { list, open, title, deleted, openNotebook, create, rename, remove, restore, forgetDeleted }
}
