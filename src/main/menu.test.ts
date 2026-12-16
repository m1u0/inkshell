import { expect, it, vi } from 'vitest'
import { BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron'
import { installMenu } from './menu'
import type { Sessions } from './storage/sessions'
import type { Bridge } from './ipc'
import type { AcpClient } from './acp/client'

vi.mock('electron', () => ({
  app: { isPackaged: true },
  BrowserWindow: { getAllWindows: vi.fn() },
  Menu: { buildFromTemplate: vi.fn(), setApplicationMenu: vi.fn() }
}))

it('places Settings after About and reopens a closed window before sending it', () => {
  const activate = vi.fn()
  const action = vi.fn()
  installMenu(
    { settings: { value: {} } } as Sessions,
    { action } as unknown as Bridge,
    {} as AcpClient,
    activate
  )
  const menu = vi.mocked(Menu.buildFromTemplate).mock.calls[0]![0][0]!.submenu as MenuItemConstructorOptions[]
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
