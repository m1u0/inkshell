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
  const api = { getAppState: () => ({ scrollX: 0, scrollY: 0 }), getSceneElements: () => current }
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
