import { dialog, type BrowserWindow, type MessageBoxOptions } from 'electron'

// Do not tear down the renderer or the tutor until saving succeeds or the
// student explicitly discards the changes. A failed retry asks again.
export async function confirmClose(
  window: BrowserWindow | undefined,
  quitting: boolean,
  save: () => Promise<boolean>
) {
  while (true) {
    try {
      if (await save()) return 'saved'
    } catch (error) {
      console.error('Could not finish saving', error)
    }
    const options: MessageBoxOptions = {
      type: 'warning',
      message: 'Your last changes could not be saved.',
      detail: quitting
        ? 'If you quit now, those changes will be lost.'
        : 'If you close this window now, those changes will be lost.',
      buttons: ['Try Again', 'Keep Working', quitting ? 'Quit Without Saving' : 'Close Without Saving'],
      defaultId: 1,
      cancelId: 1,
      noLink: true
    }
    const { response } =
      window && !window.isDestroyed()
        ? await dialog.showMessageBox(window, options)
        : await dialog.showMessageBox(options)
    if (response !== 0) return response === 2 ? 'discard' : 'keep'
  }
}
