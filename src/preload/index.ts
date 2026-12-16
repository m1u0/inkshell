import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { EVENT, INVOKE, REPLY } from '../shared/channels'
import type { CanvasRequest, InkshellApi } from '../shared/types'

function listen<T>(channel: string, listener: (value: T) => void) {
  const receive = (_event: IpcRendererEvent, value: T) => listener(value)
  ipcRenderer.on(channel, receive)
  return () => {
    ipcRenderer.removeListener(channel, receive)
  }
}

const api: InkshellApi = {
  notebooks: {
    list: () => ipcRenderer.invoke(INVOKE.notebooksList),
    open: (id) => ipcRenderer.invoke(INVOKE.notebooksOpen, id),
    openLast: () => ipcRenderer.invoke(INVOKE.notebooksOpenLast),
    create: () => ipcRenderer.invoke(INVOKE.notebooksCreate),
    rename: (request) => ipcRenderer.invoke(INVOKE.notebooksRename, request),
    save: (request) => ipcRenderer.invoke(INVOKE.notebooksSave, request),
    remove: (id) => ipcRenderer.invoke(INVOKE.notebooksRemove, id),
    restore: (id) => ipcRenderer.invoke(INVOKE.notebooksRestore, id),
    onChanged: (listener) => listen(EVENT.notebooksChanged, listener)
  },
  tutor: {
    status: () => ipcRenderer.invoke(INVOKE.tutorStatus),
    recheck: () => ipcRenderer.invoke(INVOKE.tutorRecheck),
    signIn: () => ipcRenderer.invoke(INVOKE.tutorSignIn),
    send: (request) => ipcRenderer.invoke(INVOKE.tutorSend, request),
    cancel: (id) => ipcRenderer.invoke(INVOKE.tutorCancel, id),
    onStatus: (listener) => listen(EVENT.tutorStatus, listener),
    onEvent: (listener) => listen(EVENT.tutorEvent, listener)
  },
  canvas: {
    onCancelled: (listener) => listen(EVENT.canvasCancelled, listener),
    onRequest: (handler) =>
      listen(EVENT.canvasRequest, async (request: CanvasRequest) => {
        const { requestId } = request
        try {
          ipcRenderer.send(REPLY.canvasReply, { requestId, result: await handler(request) })
        } catch {
          ipcRenderer.send(REPLY.canvasReply, {
            requestId,
            result: { ok: false, code: 'failed', message: 'Canvas request failed' }
          })
        }
      })
  },
  app: {
    onMenu: (listener) => listen(EVENT.menuAction, listener),
    onFlush: (handler) =>
      listen(EVENT.flushRequest, async (id: string) => {
        try {
          await handler()
          ipcRenderer.send(REPLY.flushed, id, true)
        } catch {
          ipcRenderer.send(REPLY.flushed, id, false)
        }
      })
  }
}
contextBridge.exposeInMainWorld('inkshell', api)
