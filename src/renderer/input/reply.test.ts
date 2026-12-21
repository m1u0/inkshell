import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { type Reply, useReply } from './reply'

let reply: Reply
let inking: boolean
let show: (canSend: boolean) => Promise<void>
let unmount: () => Promise<void>
const onSend = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  inking = false
  const root = createRoot(document.createElement('div'))
  const Host = ({ canSend }: { canSend: boolean }) => {
    reply = useReply({ canSend, initial: '', isInking: () => inking, onSend, onDraft: vi.fn(), onWords: vi.fn(), onBegin: vi.fn() })
    return null
  }
  show = (canSend) => act(async () => root.render(createElement(Host, { canSend })))
  unmount = () => act(async () => root.unmount())
})
afterEach(async () => {
  await unmount()
  onSend.mockReset()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const wait = () => act(async () => void vi.advanceTimersByTime(60_000))

it('never sends words by itself, however they arrived', async () => {
  await show(true)
  await act(async () => reply.change('several words dictated at once'))
  await wait()
  expect(onSend).not.toHaveBeenCalled()
  await act(async () => reply.send())
  expect(onSend).toHaveBeenCalledExactlyOnceWith('several words dictated at once')
  expect(reply.draft).toBe('')
})

it('sends once the tutor is free and the stroke is finished', async () => {
  await show(false)
  await act(async () => reply.change('why this sign'))
  await act(async () => reply.send())
  expect(reply.isDue).toBe(true)
  inking = true
  await show(true)
  await wait()
  expect(onSend).not.toHaveBeenCalled()
  inking = false
  await wait()
  expect(onSend).toHaveBeenCalledExactlyOnceWith('why this sign')
})

it('takes back a waiting send when the words change', async () => {
  await show(false)
  await act(async () => reply.change('why this'))
  await act(async () => reply.send())
  await act(async () => reply.change('why this sign'))
  await show(true)
  await wait()
  expect(onSend).not.toHaveBeenCalled()
})
