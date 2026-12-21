import { expect, it, vi } from 'vitest'
import { BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron'
import { installMenu } from './menu'
import type { Sessions } from './storage/sessions'
import type { Bridge } from './ipc'
import type { Tutor } from './acp/tutor'

const app = vi.hoisted(() => ({ isPackaged: true }))
vi.mock('electron', () => ({
  app,
  BrowserWindow: { getAllWindows: vi.fn() },
  Menu: { buildFromTemplate: vi.fn(), setApplicationMenu: vi.fn() }
}))

const tutor = {
  provider: 'claude',
  config: [{ id: 'model', currentValue: 'default', options: ['default', 'opus'].map((value) => ({ value, name: value })) }],
  choose: vi.fn(async () => {}),
  warm: vi.fn()
}

function buildMenu(label: string, isPackaged = true) {
  app.isPackaged = isPackaged
  const activate = vi.fn()
  const action = vi.fn()
  installMenu(
    { settings: { value: {}, choice: () => ({ model: 'opus', effort: 'low' }) } } as unknown as Sessions,
    { action } as unknown as Bridge,
    tutor as unknown as Tutor,
    activate
  )
  const template = vi.mocked(Menu.buildFromTemplate).mock.lastCall![0]
  const menu = template.find((item) => item.label === label)!.submenu as MenuItemConstructorOptions[]
  return { menu, activate, action }
}

it('places Settings after About and reopens a closed window before sending it', () => {
  const { menu, activate, action } = buildMenu('Inkshell')
  const [about, settings] = menu.filter((item) => item.type !== 'separator')
  expect(about?.role).toBe('about')
  expect(settings).toMatchObject({ label: 'Settings…', accelerator: 'CmdOrCtrl+,' })
  const click = settings!.click as () => void
  vi.mocked(BrowserWindow.getAllWindows)
    .mockReturnValueOnce([])
    .mockReturnValueOnce([{} as BrowserWindow])
  click()
  expect(activate).toHaveBeenCalledBefore(action)
  click()
  expect(activate).toHaveBeenCalledTimes(1)
  expect(action.mock.calls).toEqual([['settings'], ['settings']])
})

it.each([true, false])('puts Expand Conversation first in View (packaged: %s)', (packaged) => {
  const { menu, activate, action } = buildMenu('View', packaged)
  expect(menu[0]).toMatchObject({ label: 'Expand Conversation', accelerator: 'CmdOrCtrl+E' })
  expect(menu[1]?.type).toBe('separator')
  const click = menu[0]!.click as () => void
  vi.mocked(BrowserWindow.getAllWindows)
    .mockReturnValueOnce([])
    .mockReturnValueOnce([{} as BrowserWindow])
  click()
  expect(activate).toHaveBeenCalledOnce()
  expect(action).not.toHaveBeenCalled()
  click()
  expect(action.mock.calls).toEqual([['conversation']])
})

it('offers both providers and the models of the current one', () => {
  const { menu } = buildMenu('Tutor')
  const items = (label: string) => menu.find((item) => item.label === label)!.submenu as MenuItemConstructorOptions[]
  expect(items('Provider').map(({ label, checked }) => [label, checked])).toEqual([['Antigravity', false], ['Claude Code', true]])
  expect(items('Model').map(({ label, checked }) => [label, checked])).toEqual([['default', false], ['opus', true]])
  ;(items('Provider')[0]!.click as () => void)()
  expect(tutor.choose).toHaveBeenCalledWith('antigravity')
})
