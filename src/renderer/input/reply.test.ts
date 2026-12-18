import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { type Reply, useReply } from './reply'

vi.mock('../styles/tokens', () => ({ amount: () => 1000 }))

it('waits through a stroke and sends a queued dictation once after the pause', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot(document.createElement('div'))
  const onSend = vi.fn()
  let reply!: Reply
  let inking = false
  const Host = ({ canSend }: { canSend: boolean }) => {
    reply = useReply({ canSend, initial: '', isInking: () => inking, onSend, onDraft: vi.fn(), onWords: vi.fn(), onBegin: vi.fn() })
    return null
  }
  try {
    await act(() => root.render(createElement(Host, { canSend: false })))
    await act(() => reply.change('why this sign', false))
    await act(() => { vi.advanceTimersByTime(1000) })
    expect(reply.isDue).toBe(true)
    inking = true
    await act(() => root.render(createElement(Host, { canSend: true })))
    await act(() => { vi.advanceTimersByTime(1000) })
    expect(onSend).not.toHaveBeenCalled()
    inking = false
    await act(() => { vi.advanceTimersByTime(1000) })
    expect(onSend).toHaveBeenCalledExactlyOnceWith('why this sign')
  } finally {
    await act(() => root.unmount())
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
