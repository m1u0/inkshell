import { app, BrowserWindow, dialog, Menu, type MenuItemConstructorOptions as Item } from 'electron'
import { NAMES } from '../shared/install'
import type { MenuAction, Provider } from '../shared/types'
import type { Bridge } from './ipc'
import type { Tutor } from './acp/tutor'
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

export function installMenu(store: Sessions, bridge: Bridge, tutor: Tutor, activate: () => void) {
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
    const radio = (label: string, checked: boolean, choose: () => Promise<unknown>): Item => ({
      label,
      type: 'radio',
      checked,
      click: () => {
        void choose().catch(console.error)
        build()
        void tutor.warm()
      }
    })
    const provider = (value: Provider) =>
      radio(NAMES[value], !tutor.isOpen && tutor.provider === value, () => tutor.choose(value))
    const mode = (value: typeof prefs.mode, label: string) =>
      radio(label, prefs.mode === value, () => store.settings.update({ mode: value }))
    function choices(field: 'model' | 'effort', ...ids: string[]) {
      const option = tutor.config.find((c) => ids.includes(c.id))
      const saved = store.settings.choice(tutor.provider)[field]
      const current = option?.options.some((o) => o.value === saved) ? saved : option?.currentValue
      return (
        option?.options.map((o) =>
          radio(o.name, o.value === current, () => store.settings.choose(tutor.provider, { [field]: o.value }))
        ) ?? []
      )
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
          mode('socratic', 'Socratic'),
          mode('partner', 'Study Partner'),
          separator,
          { label: 'Provider', submenu: [provider('antigravity'), provider('claude')] },
          { label: 'Model', submenu: choices('model', 'model') },
          { label: 'Thinking Level', submenu: choices('effort', 'thought_level', 'effort') }
        ]
      },
      { role: 'windowMenu', label: 'Window' }
    ]
    Menu.setApplicationMenu(Menu.buildFromTemplate(template))
  }
  tutor.onConfig = build
  build()
}
