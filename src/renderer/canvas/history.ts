/**
 * Excalidraw's history has no public undo. Its own buttons stay mounted but hidden
 * (see excalidraw-skin.css), and pressing them is the one supported way in.
 */
const button = (host: HTMLElement, name: 'undo' | 'redo') => host.querySelector<HTMLButtonElement>(`[data-testid="button-${name}"]`)

export const undo = (host: HTMLElement): void => button(host, 'undo')?.click()
export const redo = (host: HTMLElement): void => button(host, 'redo')?.click()

/** Reports whether there is anything to undo, now and whenever that changes. */
export function watchUndo(host: HTMLElement, report: (canUndo: boolean) => void): () => void {
  let last: boolean | null = null
  const check = () => {
    const undoButton = button(host, 'undo')
    const now = !!undoButton && !undoButton.disabled
    if (now !== last) report((last = now))
  }
  const observer = new MutationObserver(check)
  observer.observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled'] })
  check()
  return () => observer.disconnect()
}
