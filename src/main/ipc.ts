import { randomUUID } from 'node:crypto'
import { ipcMain, nativeTheme, type WebContents, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { EVENT, INVOKE, REPLY } from '../shared/channels'
import {
  canvasReplySchema,
  changeSettingsSchema,
  notebookIdSchema,
  renameNotebookSchema,
  saveNotebookSchema,
  settingsSchema,
  turnRequestSchema
} from '../shared/schemas'
import type { CanvasCommand, CanvasRequest, CanvasResult, MenuAction } from '../shared/types'
import type { Sessions } from './storage/sessions'
import type { AcpClient } from './acp/client'
import { Turns } from './turns'

const unavailable = { ok: false, code: 'notebook-closed', message: 'Notebook is no longer open' } as const

export function installIpc(store: Sessions, client: AcpClient) {
  let contents: WebContents | undefined
  let loaded = false
  const send = (channel: string, data: unknown) => {
    if (contents && !contents.isDestroyed()) contents.send(channel, data)
  }
  const trusted = (event: IpcMainEvent | IpcMainInvokeEvent) =>
    !!contents && event.sender === contents && event.senderFrame === contents.mainFrame

  const pending = new Map<
    string,
    { notebookId: string; turnId: string | null; finish: (result: CanvasResult, replied?: boolean) => void }
  >()
  function canvas(notebookId: string, turnId: string | null, command: CanvasCommand, signal?: AbortSignal) {
    return new Promise<CanvasResult>((resolve) => {
      if (signal?.aborted || !contents || contents.isDestroyed() || notebookId !== store.current)
        return resolve(unavailable)
      const requestId = randomUUID()
      const timer = setTimeout(
        () => finish({ ok: false, code: 'failed', message: 'Canvas timed out' }),
        150_000
      )
      const cancel = () => finish({ ok: false, code: 'failed', message: 'Turn cancelled' })
      const finish = (result: CanvasResult, replied = false) => {
        if (!pending.delete(requestId)) return
        clearTimeout(timer)
        signal?.removeEventListener('abort', cancel)
        resolve(result)
        if (!replied) send(EVENT.canvasCancelled, requestId)
      }
      signal?.addEventListener('abort', cancel, { once: true })
      pending.set(requestId, { notebookId, turnId, finish })
      send(EVENT.canvasRequest, { requestId, notebookId, turnId, command } satisfies CanvasRequest)
    })
  }

  const flushes = new Map<string, (success: boolean) => void>()
  function flush() {
    return new Promise<boolean>((resolve) => {
      if (!contents || contents.isDestroyed()) return resolve(true)
      const id = randomUUID()
      const timer = setTimeout(() => finish(false), 2000)
      const finish = (success: boolean) => {
        clearTimeout(timer)
        flushes.delete(id)
        resolve(success)
      }
      flushes.set(id, finish)
      send(EVENT.flushRequest, id)
    })
  }
  ipcMain.on(REPLY.canvasReply, (event, value) => {
    if (!trusted(event)) return
    const reply = canvasReplySchema.safeParse(value)
    if (reply.success) pending.get(reply.data.requestId)?.finish(reply.data.result, true)
  })
  ipcMain.on(REPLY.flushed, (event, id, success) => {
    if (trusted(event) && typeof id === 'string') flushes.get(id)?.(success === true)
  })
  store.onChanged = (list) => send(EVENT.notebooksChanged, list)
  client.onStatus = (status) => send(EVENT.tutorStatus, status)
  const turns = new Turns(store, client, canvas, (event) => send(EVENT.tutorEvent, event))

  const handle = (name: keyof typeof INVOKE, handler: (value: unknown) => unknown) => {
    ipcMain.handle(INVOKE[name], (event, value) => {
      if (!trusted(event)) throw new Error('Invalid sender')
      return handler(value)
    })
  }
  const opened = (book: Awaited<ReturnType<Sessions['open']>>) => {
    for (const entry of pending.values()) if (entry.notebookId !== book.id) entry.finish(unavailable)
    void client.warm()
    return turns.withActive(book)
  }
  handle('settingsGet', () => settingsSchema.parse(store.settings.value))
  handle('settingsSet', (value) => {
    const { theme, cursor } = changeSettingsSchema.parse(value)
    if (!theme && !cursor) return
    if (theme) nativeTheme.themeSource = theme
    return store.settings.update({ ...(theme && { theme }), ...(cursor && { cursor }) })
  })
  handle('notebooksList', () => store.list())
  handle('notebooksOpen', (value) => store.open(notebookIdSchema.parse(value)).then(opened))
  handle('notebooksOpenLast', () => store.open().then(opened))
  handle('notebooksCreate', () => store.create().then(opened))
  handle('notebooksRename', (value) => store.rename(renameNotebookSchema.parse(value)))
  handle('notebooksSave', (value) => store.save(saveNotebookSchema.parse(value)))
  handle('notebooksRemove', async (value) => {
    const id = notebookIdSchema.parse(value)
    for (const entry of pending.values()) if (entry.notebookId === id) entry.finish(unavailable)
    await turns.stop(id)
    await store.remove(id)
  })
  handle('notebooksRestore', (value) => store.restore(notebookIdSchema.parse(value)))
  handle('tutorStatus', () => client.status)
  handle('tutorSignIn', () => client.signIn())
  handle('tutorRecheck', () => client.check())
  handle('tutorSend', (value) => turns.send(turnRequestSchema.parse(value)))
  handle('tutorCancel', (value) => {
    const id = z.uuid().parse(value)
    turns.cancel(id)
    for (const entry of pending.values())
      if (entry.turnId === id) entry.finish({ ok: false, code: 'failed', message: 'Turn cancelled' })
  })

  function releaseRequests() {
    for (const entry of pending.values()) entry.finish(unavailable)
    for (const finish of flushes.values()) finish(false)
  }

  return {
    attach(window: WebContents) {
      releaseRequests()
      contents = window
      loaded = false
      window.on('did-finish-load', () => {
        if (contents === window) loaded = true
      })
      const release = () => {
        if (contents === window) releaseRequests()
      }
      window.on('render-process-gone', release)
      window.on('did-start-loading', release)
      window.once('destroyed', () => {
        release()
        if (contents === window) contents = undefined
      })
    },
    flush,
    canvas,
    action(action: MenuAction) {
      const web = contents
      if (action === 'settings' && web && !loaded) {
        web.once('did-finish-load', () => {
          if (web === contents) send(EVENT.menuAction, action)
        })
      } else send(EVENT.menuAction, action)
    },
    stopTurns: () => turns.stopAll(),
    close: () => {
      releaseRequests()
      return turns.close()
    }
  }
}
export type Bridge = ReturnType<typeof installIpc>
