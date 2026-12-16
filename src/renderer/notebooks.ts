import { useCallback, useEffect, useState } from 'react'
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
 * The list of notebooks and the one that is open. `leave` saves the open board. It runs last, just before
 * the board is replaced, because the pen may still be writing while the next notebook loads.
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
    async (next: Notebook) => {
      try {
        await leave()
      } catch (reason) {
        if (open) await notebooks.open(open.id)
        throw reason
      }
      setOpen(next)
    },
    [notebooks, open, leave]
  )

  const openNotebook = useCallback(
    async (id: string) => {
      if (id !== open?.id) await turnTo(await notebooks.open(id))
    },
    [notebooks, open?.id, turnTo]
  )

  const create = useCallback(async () => {
    // Saved first, so the new notebook is the latest and heads the list.
    await leave()
    await turnTo(await notebooks.create())
    setDeleted(null)
  }, [notebooks, leave, turnTo])

  const remove = useCallback(
    async (notebook: NotebookSummary) => {
      await leave()
      await notebooks.remove(notebook.id)
      setDeleted(notebook)
      const [next] = await notebooks.list()
      if (next) setOpen(await notebooks.open(next.id))
    },
    [notebooks, leave]
  )

  const restore = useCallback(
    async (notebook: NotebookSummary) => {
      await notebooks.restore(notebook.id)
      await turnTo(await notebooks.open(notebook.id))
      setDeleted(null)
    },
    [notebooks, turnTo]
  )

  const rename = useCallback(async (id: string, title: string) => void (await notebooks.rename({ notebookId: id, title })), [notebooks])
  const forgetDeleted = useCallback(() => setDeleted(null), [])

  const title = list.find((notebook) => notebook.id === open?.id)?.title ?? open?.title ?? ''
  return { list, open, title, deleted, openNotebook, create, rename, remove, restore, forgetDeleted }
}
