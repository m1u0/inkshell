/** IPC channel names. Used by src/main/ipc.ts and src/preload/index.ts only. */

/** Renderer asks, main answers (ipcRenderer.invoke). */
export const INVOKE = {
  notebooksList: 'notebooks:list',
  notebooksOpen: 'notebooks:open',
  notebooksOpenLast: 'notebooks:open-last',
  notebooksCreate: 'notebooks:create',
  notebooksRename: 'notebooks:rename',
  notebooksSave: 'notebooks:save',
  notebooksRemove: 'notebooks:remove',
  notebooksRestore: 'notebooks:restore',
  tutorStatus: 'tutor:status',
  tutorRecheck: 'tutor:recheck',
  tutorSignIn: 'tutor:sign-in',
  tutorChoose: 'tutor:choose',
  tutorCopyInstall: 'tutor:copy-install',
  tutorSend: 'tutor:send',
  tutorCancel: 'tutor:cancel',
  settingsGet: 'settings:get',
  settingsSet: 'settings:set'
} as const

/** Main tells the renderer (webContents.send). */
export const EVENT = {
  notebooksChanged: 'notebooks:changed',
  tutorStatus: 'tutor:status-changed',
  tutorEvent: 'tutor:event',
  canvasRequest: 'canvas:request',
  canvasCancelled: 'canvas:cancelled',
  menuAction: 'app:menu',
  flushRequest: 'app:flush'
} as const

/** Renderer answers a request that main started (ipcRenderer.send). */
export const REPLY = {
  canvasReply: 'canvas:reply',
  flushed: 'app:flushed'
} as const
