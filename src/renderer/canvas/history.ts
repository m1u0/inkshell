/**
 * Excalidraw's history has no public undo. Its own buttons stay mounted but hidden
 * (see excalidraw-skin.css), and pressing them is the one supported way in.
 */
const button = (host: HTMLElement, name: 'undo' | 'redo') => host.querySelector<HTMLButtonElement>(`[data-testid="button-${name}"]`)

export const undo = (host: HTMLElement): void => button(host, 'undo')?.click()
export const redo = (host: HTMLElement): void => button(host, 'redo')?.click()

export type HistoryState = { canUndo: boolean; canRedo: boolean }

export function watchHistory(host: HTMLElement, report: (state: HistoryState) => void): () => void {
  let last: HistoryState | undefined
  const check = () => {
    const canUndo = button(host, 'undo')?.disabled === false
    const canRedo = button(host, 'redo')?.disabled === false
    if (last?.canUndo === canUndo && last.canRedo === canRedo) return
    last = { canUndo, canRedo }
    report(last)
  }
  const observer = new MutationObserver(check)
  observer.observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled'] })
  check()
  return () => observer.disconnect()
}
