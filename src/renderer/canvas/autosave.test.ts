import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, expect, test, vi } from 'vitest'
import { type Autosave, useAutosave } from './autosave'
import type { Board } from './Whiteboard'

vi.mock('./snapshot', () => ({ sceneOf: () => 'scene', previewOf: () => null }))
vi.mock('../styles/tokens', () => ({ amount: () => 1000 }))

const save = vi.fn(async () => {})

beforeEach(() => {
  save.mockClear()
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  Object.assign(window, { inkshell: { notebooks: { save }, app: { onFlush: () => () => {} } } })
})

/** A board that was read from disk with `opened` on it, and now holds `current`. */
async function autosaveFor(opened: unknown[], current: unknown[]): Promise<Autosave> {
  const api = { getAppState: () => ({ scrollX: 0, scrollY: 0, zoom: { value: 1 } }), getSceneElements: () => current }
  const board = { current: { api, opened, isInking: () => false } as unknown as Board }
  let autosave: Autosave
  const Host = () => {
    autosave = useAutosave({ id: 'a', scroll: { x: 0, y: 0 } }, board)
    return null
  }
  await act(async () => createRoot(document.createElement('div')).render(createElement(Host)))
  return autosave!
}

const stroke = { id: 'stroke', version: 1 }

test('saves a stroke that was already there at the first change', async () => {
  const autosave = await autosaveFor([], [stroke])
  autosave.touch()
  await autosave.flush()
  expect(save).toHaveBeenCalledTimes(1)
})

test('saves nothing when nothing changed', async () => {
  const autosave = await autosaveFor([stroke], [stroke])
  autosave.touch()
  await autosave.flush()
  expect(save).not.toHaveBeenCalled()
})

test('never saves a board that has not finished loading', async () => {
  const autosave = await autosaveFor([stroke], [])
  await autosave.flush()
  expect(save).not.toHaveBeenCalled()
})

test('settle waits for a failed autosave and leaves the same revision retryable', async () => {
  let fail!: (reason: Error) => void
  save.mockImplementationOnce(() => new Promise<void>((_, reject) => { fail = reject }))
  const autosave = await autosaveFor([], [stroke])
  autosave.touch()
  const first = autosave.flush()
  const leaving = autosave.settle()
  await act(async () => {
    fail(new Error('full'))
    await expect(first).rejects.toThrow('full')
    await expect(leaving).rejects.toThrow('full')
  })
  await act(() => autosave.settle())
  expect(save).toHaveBeenCalledTimes(2)
})

test('a lasso drop during an in-flight write is saved before leaving', async () => {
  let finish!: () => void
  save.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve }))
  const elements = [{ ...stroke, versionNonce: 1 }]
  const autosave = await autosaveFor([], elements)
  autosave.touch()
  const first = autosave.flush()
  const leaving = autosave.settle()
  elements[0] = { ...stroke, versionNonce: 2 }
  expect(save).toHaveBeenCalledTimes(1)
  finish()
  await Promise.all([first, leaving])
  expect(save).toHaveBeenCalledTimes(2)
})
