import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { TutorEvent } from '../shared/types'
import { type Notebooks, useNotebooks } from './notebooks'

it('saves before opening and keeps a turn that finishes during the final save', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot(document.createElement('div'))
  const leave = vi.fn(async () => {})
  let send!: (event: TutorEvent) => void
  const open = vi.fn(async () => ({ id: 'b', messages: [], activeTurn: { turnId: 't' } }))
  vi.stubGlobal('inkshell', {
    notebooks: { open, openLast: async () => ({ id: 'a' }), list: async () => [], onChanged: () => () => {} },
    tutor: { onEvent: (listener: typeof send) => { send = listener; return () => {} } }
  })
  let books!: Notebooks
  const Host = () => {
    books = useNotebooks(leave)
    return null
  }
  try {
    await act(() => root.render(createElement(Host)))
    leave.mockRejectedValueOnce(new Error('full'))
    await expect(books.openNotebook('b')).rejects.toThrow('full')
    expect(open).not.toHaveBeenCalled()
    expect(books.open?.id).toBe('a')
    const message = { id: 'm', author: 'tutor' as const, text: 'Finished', createdAt: 1 }
    leave.mockResolvedValueOnce(undefined).mockImplementationOnce(async () => {
      send({ type: 'done', turnId: 't', notebookId: 'b', message })
    })
    await act(() => books.openNotebook('b'))
    expect(books.open).toMatchObject({ id: 'b', activeTurn: null, messages: [message] })
  } finally {
    await act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})
