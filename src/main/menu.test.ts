import { expect, it, vi } from 'vitest'
import { BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron'
import { installMenu } from './menu'
import type { Sessions } from './storage/sessions'
import type { Bridge } from './ipc'
import type { Tutor } from './acp/tutor'

vi.mock('electron', () => ({
  app: { isPackaged: true },
  BrowserWindow: { getAllWindows: vi.fn() },
  Menu: { buildFromTemplate: vi.fn(), setApplicationMenu: vi.fn() }
}))

const tutor = {
  provider: 'claude',
  config: [{ id: 'model', currentValue: 'default', options: ['default', 'opus'].map((value) => ({ value, name: value })) }],
  choose: vi.fn(async () => {}),
  warm: vi.fn()
}

function buildMenu(label: string) {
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

it.each([
  ['Inkshell', 'Settings…', 'settings', [['settings']]],
  // Nobody can want to expand a card that has only just appeared.
  ['View', 'Expand Conversation', 'conversation', []]
])('opens a window for %s → %s when there is none', (label, name, sent, atOnce) => {
  const { menu, activate, action } = buildMenu(label)
  const click = menu.find((item) => item.label === name)!.click as () => void
  vi.mocked(BrowserWindow.getAllWindows)
    .mockReturnValueOnce([])
    .mockReturnValueOnce([{} as BrowserWindow])
  click()
  expect(activate).toHaveBeenCalledOnce()
  expect(action.mock.calls).toEqual(atOnce)
  click()
  expect(activate).toHaveBeenCalledOnce()
  expect(activate).toHaveBeenCalledBefore(action)
  expect(action).toHaveBeenLastCalledWith(sent)
})

it('offers both providers and the models of the current one', () => {
  const { menu } = buildMenu('Tutor')
  const items = (label: string) => menu.find((item) => item.label === label)!.submenu as MenuItemConstructorOptions[]
  expect(items('Provider').map(({ label, checked }) => [label, checked])).toEqual([['Antigravity', false], ['Claude Code', true]])
  expect(items('Model').map(({ label, checked }) => [label, checked])).toEqual([['default', false], ['opus', true]])
  ;(items('Provider')[0]!.click as () => void)()
  expect(tutor.choose).toHaveBeenCalledWith('antigravity')
})
