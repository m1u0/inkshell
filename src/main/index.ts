import { app, BrowserWindow, dialog, nativeTheme, screen, session, shell } from 'electron'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AcpClient } from './acp/client'
import { FormulaWorker } from './mcp/math-worker'
import { startServer } from './mcp/server'
import { Sessions } from './storage/sessions'
import { installMenu } from './menu'
import { installIpc } from './ipc'
import { confirmClose } from './shutdown'

app.setName('Inkshell')
const override = process.env.INKSHELL_DATA_DIR
if (override) app.setPath('userData', resolve(override))
const devUrl = !app.isPackaged && process.env.ELECTRON_RENDERER_URL
const output = fileURLToPath(new URL('../', import.meta.url))
const paper = () => (nativeTheme.shouldUseDarkColors ? '#17181B' : '#F7F6F2')

function windowBounds(saved?: Electron.Rectangle) {
  const area = (saved ? screen.getDisplayMatching(saved) : screen.getPrimaryDisplay()).workArea
  const width = Math.min(area.width, Math.max(720, saved?.width ?? 1440))
  const height = Math.min(area.height, Math.max(480, saved?.height ?? 900))
  const x = Math.max(
    area.x,
    Math.min(saved?.x ?? area.x + Math.floor((area.width - width) / 2), area.x + area.width - width)
  )
  const y = Math.max(
    area.y,
    Math.min(saved?.y ?? area.y + Math.floor((area.height - height) / 2), area.y + area.height - height)
  )
  return { x, y, width, height }
}

function external(url: string) {
  if (URL.canParse(url) && ['https:', 'http:'].includes(new URL(url).protocol))
    void shell.openExternal(url).catch(console.error)
}

async function start() {
  const root = app.getPath('userData')
  const store = new Sessions(root, (path) => shell.trashItem(path))
  store.onRecovered = (path) => {
    void dialog
      .showMessageBox({
        type: 'warning',
        message: 'Part of a notebook was damaged.',
        detail: 'Inkshell kept a copy of the original file at\n\n' + path,
        buttons: ['OK', 'Show in Finder']
      })
      .then(({ response }) => {
        if (response === 1) shell.showItemInFolder(path)
      })
      .catch(console.error)
  }
  const math = new FormulaWorker()
  const [server] = await Promise.all([startServer(math.render), store.init()])
  nativeTheme.themeSource = store.settings.value.theme
  const client = new AcpClient(root, server, () => store.lastSession)
  const bridge = installIpc(store, client)
  const ses = session.defaultSession
  ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  ses.setPermissionCheckHandler(() => false)
  if (!devUrl) {
    const policy =
      "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
      "img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; connect-src 'self' blob: data:; " +
      "object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'"
    ses.webRequest.onHeadersReceived((details, callback) =>
      callback({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [policy] } })
    )
  }

  let window: BrowserWindow | undefined
  let saving = false
  let quitting = false
  let finished = false
  async function requestClose(quit: boolean) {
    if (saving || quitting) return
    saving = true
    const win = window
    try {
      const confirmed = await confirmClose(win, quit, async () => {
        if (!(await bridge.flush())) return false
        if (win && !win.isDestroyed()) await store.settings.update({ bounds: win.getNormalBounds() })
        if (quit) await bridge.stopTurns()
        // A renderer flush can overlap an autosave that is already in main.
        await store.drain()
        return true
      })
      if (confirmed === 'keep') return
      if (confirmed === 'discard') store.discardFailedSave(store.current)
      if (!quit) {
        if (win && !win.isDestroyed()) win.destroy()
        return
      }
      quitting = true
      // No further input can be saved while the agent and workers exit.
      if (win && !win.isDestroyed()) win.destroy()
      try {
        await bridge.close()
        server.close()
        math.close()
        await store.emptyTrash()
      } finally {
        finished = true
        app.quit()
      }
    } finally {
      saving = false
    }
  }

  function activate() {
    if (quitting) return
    if (window) {
      if (window.isMinimized()) window.restore()
      window.show()
      window.focus()
      return
    }
    const win = (window = new BrowserWindow({
      ...windowBounds(store.settings.value.bounds),
      minWidth: 720,
      minHeight: 480,
      title: 'Inkshell',
      backgroundColor: paper(),
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 14, y: 14 },
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        preload: join(output, 'preload/index.cjs'),
        devTools: !app.isPackaged
      }
    }))
    const web = win.webContents
    bridge.attach(web)
    web.setWindowOpenHandler(({ url }) => {
      external(url)
      return { action: 'deny' }
    })
    web.on('will-navigate', (event, url) => {
      event.preventDefault()
      external(url)
    })
    web.on('will-redirect', (event) => event.preventDefault())
    web.on('will-attach-webview', (event) => event.preventDefault())
    web.on('before-input-event', (event, input) => {
      if ((input.meta || input.control) && ['=', '+', '-', '0'].includes(input.key)) event.preventDefault()
    })
    web.on('did-finish-load', () => {
      web.setZoomFactor(1)
      void web.setVisualZoomLevelLimits(1, 1).catch(console.error)
    })
    win.on('close', (event) => {
      if (finished) return
      event.preventDefault()
      void requestClose(false).catch(console.error)
    })
    win.on('closed', () => {
      window = undefined
    })
    void (devUrl ? win.loadURL(devUrl) : win.loadFile(join(output, 'renderer/index.html'))).catch(
      console.error
    )
  }
  nativeTheme.on('updated', () => window?.setBackgroundColor(paper()))
  app.on('activate', activate)
  app.on('second-instance', activate)
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
  app.on('before-quit', (event) => {
    if (finished) return
    event.preventDefault()
    void requestClose(true).catch(console.error)
  })
  installMenu(store, bridge, client, activate)
  void client.check()
  activate()
}

if (override || app.requestSingleInstanceLock()) {
  void app
    .whenReady()
    .then(start)
    .catch((error) => {
      console.error(error)
      app.quit()
    })
} else app.quit()
