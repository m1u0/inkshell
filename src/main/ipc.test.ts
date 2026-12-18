import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EVENT, INVOKE, REPLY } from '../shared/channels'
import type { CanvasRequest, InkshellApi } from '../shared/types'
import type { Sessions } from './storage/sessions'
import type { AcpClient } from './acp/client'
import { installIpc, type Bridge } from './ipc'

const electron = vi.hoisted(() => ({
  nativeTheme: { themeSource: 'system' },
  ipcMain: { on: vi.fn(), handle: vi.fn() },
  ipcRenderer: { invoke: vi.fn(), send: vi.fn(), on: vi.fn(), removeListener: vi.fn() },
  contextBridge: { exposeInMainWorld: vi.fn() }
}))
vi.mock('electron', () => electron)

const web = Object.assign(new EventEmitter(), {
  isDestroyed: () => false,
  mainFrame: {},
  send: vi.fn()
})
const sender = { sender: web, senderFrame: web.mainFrame }
const id = randomUUID()
const turnId = randomUUID()
const store = {
  current: id,
  settings: {
    value: { theme: 'dark', cursor: 'crosshair', card: null, model: 'private', last: id },
    update: vi.fn()
  },
  open: vi.fn(async (id: string) => ({ id })),
  save: vi.fn()
}
const client = { warm: vi.fn(), close: vi.fn() }
let bridge: Bridge
const invoke = (name: string, value: unknown) =>
  electron.ipcMain.handle.mock.calls.find(([channel]) => channel === name)![1](sender, value)
const reply = (name: string, ...args: unknown[]) =>
  electron.ipcMain.on.mock.calls.find(([channel]) => channel === name)![1](sender, ...args)
beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  web.removeAllListeners()
  bridge = installIpc(store as unknown as Sessions, client as unknown as AcpClient)
  bridge.attach(web as unknown as Electron.WebContents)
})
afterEach(async () => {
  await bridge.close()
  vi.useRealTimers()
})

it.each(['turn', 'timeout', 'switch', 'reload', 'gone', 'replace', 'close'])(
  'revokes a waiting drawing exactly once on %s, even if a late reply arrives',
  async (reason) => {
    const turn = new AbortController()
    const pending = bridge.canvas(id, turnId, { type: 'remove', objectId: 'test' }, turn.signal)
    const { requestId } = web.send.mock.calls[0]![1] as CanvasRequest
    switch (reason) {
      case 'turn':
        turn.abort()
        break
      case 'timeout':
        vi.advanceTimersByTime(150000)
        break
      case 'switch':
        await invoke(INVOKE.notebooksOpen, randomUUID())
        break
      case 'reload':
        web.emit('did-start-loading')
        break
      case 'gone':
        web.emit('render-process-gone')
        break
      case 'replace':
        bridge.attach(web as unknown as Electron.WebContents)
        break
      case 'close':
        await bridge.close()
    }
    expect((await pending).ok).toBe(false)
    reply(REPLY.canvasReply, { requestId, result: { ok: true, type: 'removed', objectId: 'test' } })
    vi.advanceTimersByTime(150000)
    expect(web.send.mock.calls.slice(1)).toEqual([[EVENT.canvasCancelled, requestId]])
  }
)
it('leaves completed requests alone on cancellation', async () => {
  const turn = new AbortController()
  const pending = bridge.canvas(id, turnId, { type: 'remove', objectId: 'x' }, turn.signal)
  const { requestId } = web.send.mock.calls[0]![1]
  reply(REPLY.canvasReply, { requestId, result: { ok: true, type: 'removed', objectId: 'x' } })
  turn.abort()
  expect((await pending).ok).toBe(true)
  expect(web.send).toHaveBeenCalledTimes(1)
})
it('times out an unanswered flush and ignores late success during a retry', async () => {
  const pending = bridge.flush()
  const first = web.send.mock.calls[0]![1]
  vi.advanceTimersByTime(2000)
  expect(await pending).toBe(false)
  const retry = bridge.flush()
  reply(REPLY.flushed, first, true)
  reply(REPLY.flushed, web.send.mock.calls[1]![1], false)
  expect(await retry).toBe(false)
})
async function preload() {
  vi.resetModules()
  await import('../preload/index')
  return electron.contextBridge.exposeInMainWorld.mock.calls[0]![1] as InkshellApi
}

it('bridges cancellation ids and reports a rejected flush as a failure', async () => {
  const api = await preload()
  const listener = vi.fn()
  const unsubscribe = api.canvas.onCancelled(listener)
  api.app.onFlush(async () => {
    throw new Error('read-only')
  })
  const event = (channel: string, id: string) =>
    electron.ipcRenderer.on.mock.calls.find(([name]) => name === channel)![1]({}, id)
  event(EVENT.canvasCancelled, 'request')
  expect(listener).toHaveBeenCalledWith('request')
  unsubscribe()
  expect(electron.ipcRenderer.removeListener).toHaveBeenCalledWith(
    EVENT.canvasCancelled,
    expect.any(Function)
  )
  await event(EVENT.flushRequest, 'flush')
  expect(electron.ipcRenderer.send).toHaveBeenCalledWith(REPLY.flushed, 'flush', false)
})

it('exposes only public preferences and applies validated changes without clearing missing keys', () => {
  expect(invoke(INVOKE.settingsGet, undefined)).toEqual({ theme: 'dark', cursor: 'crosshair', card: null })
  expect(() => invoke(INVOKE.settingsSet, { theme: 'light', cursor: 'unknown' })).toThrow()
  expect(electron.nativeTheme.themeSource).toBe('system')
  invoke(INVOKE.settingsSet, { theme: undefined, card: undefined, model: 'other' })
  expect(store.settings.update).not.toHaveBeenCalled()
  invoke(INVOKE.settingsSet, { cursor: undefined, theme: 'light', last: null })
  expect(electron.nativeTheme.themeSource).toBe('light')
  invoke(INVOKE.settingsSet, { theme: undefined, cursor: 'crosshair' })
  expect(store.settings.update.mock.calls).toStrictEqual([[{ theme: 'light' }], [{ cursor: 'crosshair' }]])
  expect(electron.nativeTheme.themeSource).toBe('light')
})

it('saves and resets the card position', () => {
  const card = { side: 'right', x: 10, y: 20 }
  invoke(INVOKE.settingsSet, { card })
  invoke(INVOKE.settingsSet, { card: null })
  expect(store.settings.update.mock.calls).toEqual([[{ card }], [{ card: null }]])
})

it('bridges preferences and delivers Settings once when the window opens before React subscribes', async () => {
  const api = await preload()
  await api.settings.get()
  await api.settings.set({ cursor: 'arrow' })
  expect(electron.ipcRenderer.invoke.mock.calls).toEqual([
    [INVOKE.settingsGet],
    [INVOKE.settingsSet, { cursor: 'arrow' }]
  ])
  const menu = electron.ipcRenderer.on.mock.calls.find(([channel]) => channel === EVENT.menuAction)![1]
  menu({}, 'settings')
  const listener = vi.fn()
  api.app.onMenu(listener)()
  api.app.onMenu(listener)()
  expect(listener.mock.calls).toEqual([['settings']])
  bridge.action('settings')
  expect(web.send.mock.calls).toEqual([[EVENT.menuAction, 'settings']])
})

it('accepts a 200,000 character message and rejects anything longer before saving', async () => {
  const append = vi.fn(async () => {
    throw new Error('Reached storage')
  })
  Object.assign(store, { append })
  const request = {
    turnId,
    notebookId: id,
    text: 'A'.repeat(200_000),
    pointing: null,
    board: { marks: [], viewport: { x: 0, y: 0, width: 1, height: 1 } }
  }
  await expect(invoke(INVOKE.tutorSend, request)).rejects.toThrow('Reached storage')
  expect(() => invoke(INVOKE.tutorSend, { ...request, text: request.text + 'B' })).toThrow()
  expect(() => invoke(INVOKE.tutorSend, { ...request, text: '  ' })).toThrow('A silent turn needs handwriting')
  expect(append).toHaveBeenCalledTimes(1)
})
