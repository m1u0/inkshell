import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Activity } from '../../shared/types'
import { ActivityLine } from './ActivityLine'

vi.mock('../styles/tokens', () => ({ amount: () => 900 }))
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

test('shows every tool for long enough to read, even when they finish at once', () => {
  const host = document.createElement('div')
  const root = createRoot(host)
  const say = (kind: Activity['kind'], about: string | null = null) => act(() => root.render(createElement(ActivityLine, { activity: { kind, about } })))
  const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms))

  say('starting')
  say('reading')
  pass(5)
  expect(host.textContent).toBe('Looking at your work')
  pass(5000)
  // As measured from agy: two tools and the thinking between them within 25 ms.
  for (const step of [['erasing'], ['thinking'], ['drawing', 'RC circuit'], ['thinking']] as const) {
    say(step[0], step[1] ?? null)
    pass(8)
  }
  expect(host.textContent).toBe('Tidying up')
  pass(900)
  expect(host.textContent).toBe('Drawing: RC circuit')
  pass(900)
  expect(host.textContent).toBe('Thinking')
  act(() => root.unmount())
})
