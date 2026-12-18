import { app, BrowserWindow, dialog, Menu, type MenuItemConstructorOptions as Item } from 'electron'
import type { MenuAction } from '../shared/types'
import type { Bridge } from './ipc'
import type { AcpClient, Config } from './acp/client'
import type { Sessions } from './storage/sessions'
import { atomicWrite } from './storage/settings'

async function exportBoard(store: Sessions, bridge: Bridge, format: 'png' | 'excalidraw') {
  const window = BrowserWindow.getFocusedWindow()
  if (!window) return
  const id = store.current
  const title = store
    .list()
    .find((book) => book.id === id)!
    .title.replace(/[/:\0]/g, '-')
  const result = await dialog.showSaveDialog(window, {
    defaultPath: title + '.' + format,
    filters: [{ name: format === 'png' ? 'PNG' : 'Excalidraw', extensions: [format] }]
  })
  if (result.canceled || !result.filePath) return
  if (!(await bridge.flush())) throw new Error('Could not finish saving this drawing')
  if (format === 'excalidraw') return atomicWrite(result.filePath, await store.drawing(id))
  const response = await bridge.canvas(id, null, { type: 'capture', area: 'full' })
  if (!response.ok || response.type !== 'capture' || !response.image) throw new Error('No image available')
  await atomicWrite(result.filePath, response.image.data)
}

export function installMenu(store: Sessions, bridge: Bridge, client: AcpClient, activate: () => void) {
  let config: Config = []
  const separator: Item = { type: 'separator' }
  const action = (label: string, name: MenuAction, accelerator?: string): Item => ({
    label,
    accelerator,
    click: () => {
      if (!BrowserWindow.getAllWindows().length) {
        if (name === 'new-notebook') return void store.create().then(activate).catch(console.error)
        activate()
        if (name !== 'settings') return
      }
      bridge.action(name)
    }
  })
  const save = (format: 'png' | 'excalidraw') => () => {
    void exportBoard(store, bridge, format).catch((error) =>
      dialog.showErrorBox('Export failed', error.message)
    )
  }

  function build() {
    const prefs = store.settings.value
    const radio = (
      field: 'model' | 'effort' | 'mode',
      value: string,
      label: string,
      current: string
    ): Item => ({
      label,
      type: 'radio',
      checked: current === value,
      click: () => {
        void store.settings.update({ [field]: value }).catch(console.error)
        build()
        void client.warm()
      }
    })
    function choices(field: 'model' | 'effort', id: string) {
      const option = config.find((c) => c.id === id)
      const current = option?.options.some((o) => o.value === prefs[field])
        ? prefs[field]
        : option?.currentValue
      return option?.options.map((o) => radio(field, o.value, o.name, current!)) ?? []
    }
    const template: Item[] = [
      {
        label: 'Inkshell',
        submenu: [
          { role: 'about' },
          separator,
          action('Settings…', 'settings', 'CmdOrCtrl+,'),
          separator,
          { role: 'services' },
          separator,
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          separator,
          { role: 'quit' }
        ]
      },
      {
        label: 'File',
        submenu: [
          action('New Notebook', 'new-notebook', 'CmdOrCtrl+N'),
          action('Open Notebook…', 'toggle-notebooks', 'CmdOrCtrl+O'),
          separator,
          { label: 'Export Drawing…', accelerator: 'CmdOrCtrl+S', click: save('excalidraw') },
          { label: 'Export Image…', accelerator: 'CmdOrCtrl+Shift+S', click: save('png') },
          separator,
          { role: 'close' }
        ]
      },
      {
        label: 'Edit',
        submenu: [
          action('Undo', 'undo', 'CmdOrCtrl+Z'),
          action('Redo', 'redo', 'CmdOrCtrl+Shift+Z'),
          separator,
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'pasteAndMatchStyle' },
          { role: 'delete' },
          { role: 'selectAll' },
          separator,
          { role: 'startSpeaking' },
          { role: 'stopSpeaking' }
        ]
      },
      {
        label: 'View',
        submenu: [
          action('Expand Conversation', 'conversation', 'CmdOrCtrl+E'),
          separator,
          action('Zoom In', 'zoom-in', 'CmdOrCtrl+='),
          action('Zoom Out', 'zoom-out', 'CmdOrCtrl+-'),
          action('Actual Size', 'zoom-reset', 'CmdOrCtrl+0'),
          separator,
          ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' as const }, separator]),
          { role: 'togglefullscreen' }
        ]
      },
      {
        label: 'Canvas',
        submenu: [action('Pen', 'pen'), action('Eraser', 'eraser'), action('Select', 'select'), action('Pan', 'pan')]
      },
      {
        label: 'Tutor',
        submenu: [
          radio('mode', 'socratic', 'Socratic', prefs.mode),
          radio('mode', 'partner', 'Study Partner', prefs.mode),
          separator,
          { label: 'Model', submenu: choices('model', 'model') },
          { label: 'Thinking Level', submenu: choices('effort', 'thought_level') }
        ]
      },
      { role: 'windowMenu', label: 'Window' }
    ]
    Menu.setApplicationMenu(Menu.buildFromTemplate(template))
  }
  client.onConfig = (options) => {
    config = options
    build()
  }
  build()
}
