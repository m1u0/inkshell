import { expect, it, vi } from 'vitest'
import { confirmClose } from './shutdown'

const showMessageBox = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({ dialog: { showMessageBox } }))

it.each([false, true])(
  'keeps the window open by default on a failed or timed out flush, quitting %s',
  async (quitting) => {
    showMessageBox.mockResolvedValueOnce({ response: 1 })
    expect(await confirmClose(undefined, quitting, async () => false)).toBe('keep')
    expect(showMessageBox).toHaveBeenLastCalledWith(
      expect.objectContaining({
        buttons: ['Try Again', 'Keep Working', quitting ? 'Quit Without Saving' : 'Close Without Saving'],
        defaultId: 1,
        cancelId: 1
      })
    )
  }
)
it('retries a failed drain without giving up the live window', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const save = vi.fn().mockRejectedValueOnce(new Error('read-only')).mockResolvedValueOnce(true)
    showMessageBox.mockResolvedValueOnce({ response: 0 })
    expect(await confirmClose(undefined, true, save)).toBe('saved')
    expect(save).toHaveBeenCalledTimes(2)
  } finally {
    log.mockRestore()
  }
})
it('requires explicit discard after a failed retry', async () => {
  const save = vi.fn(async () => false)
  showMessageBox.mockResolvedValueOnce({ response: 0 }).mockResolvedValueOnce({ response: 2 })
  expect(await confirmClose(undefined, true, save)).toBe('discard')
  expect(save).toHaveBeenCalledTimes(2)
})
