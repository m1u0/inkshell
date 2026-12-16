import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { bottom, right } from './geometry'
import { contentOf } from './snapshot'

/** Some of the work always stays in the window, so nobody can scroll away and get lost. */
const KEEP_IN_VIEW = 120

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value))

function moveBy(api: ExcalidrawImperativeAPI, dx: number, dy: number) {
  const { scrollX, scrollY, width, height } = api.getAppState()
  const content = contentOf(api) ?? { x: 0, y: 0, width, height }
  api.updateScene({
    appState: {
      scrollX: clamp(scrollX + dx, KEEP_IN_VIEW - right(content), width - KEEP_IN_VIEW - content.x),
      scrollY: clamp(scrollY + dy, KEEP_IN_VIEW - bottom(content), height - KEEP_IN_VIEW - content.y)
    }
  })
}

/**
 * Moves the paper: two fingers on a trackpad, or hold Space and drag. A pen tablet has no wheel,
 * so Space is how the pen reaches more paper. The board always stays at 100%.
 */
export function attachPan(host: HTMLElement, api: ExcalidrawImperativeAPI): () => void {
  let space = false
  let grip: { id: number; x: number; y: number } | null = null
  const show = () => (host.dataset.pan = grip ? 'dragging' : space ? 'ready' : 'off')

  const wheel = (event: WheelEvent) => {
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.ctrlKey || event.metaKey) return
    moveBy(api, -event.deltaX, -event.deltaY)
  }

  const keydown = (event: KeyboardEvent) => {
    if (event.key !== ' ' || event.metaKey || event.ctrlKey || event.altKey) return
    const active = document.activeElement
    if (active instanceof HTMLButtonElement || active instanceof HTMLInputElement) return
    // A reply never starts with a space, and holding the key must not fill it with them.
    if (event.repeat || (active instanceof HTMLTextAreaElement && !active.value)) event.preventDefault()
    space = true
    show()
  }
  const release = () => {
    space = false
    show()
  }
  const keyup = (event: KeyboardEvent) => event.key === ' ' && release()

  const down = (event: PointerEvent) => {
    if (!space || event.button !== 0) return
    event.stopImmediatePropagation()
    event.preventDefault()
    host.setPointerCapture(event.pointerId)
    grip = { id: event.pointerId, x: event.clientX, y: event.clientY }
    show()
  }
  const move = (event: PointerEvent) => {
    if (event.pointerId !== grip?.id) return
    moveBy(api, event.clientX - grip.x, event.clientY - grip.y)
    grip = { id: grip.id, x: event.clientX, y: event.clientY }
  }
  const up = (event: PointerEvent) => {
    if (event.pointerId !== grip?.id) return
    grip = null
    show()
  }

  host.addEventListener('wheel', wheel, { capture: true, passive: false })
  host.addEventListener('pointerdown', down, true)
  window.addEventListener('keydown', keydown, true)
  window.addEventListener('keyup', keyup, true)
  window.addEventListener('blur', release)
  window.addEventListener('pointermove', move, true)
  window.addEventListener('pointerup', up, true)
  window.addEventListener('pointercancel', up, true)
  return () => {
    host.removeEventListener('wheel', wheel, true)
    host.removeEventListener('pointerdown', down, true)
    window.removeEventListener('keydown', keydown, true)
    window.removeEventListener('keyup', keyup, true)
    window.removeEventListener('blur', release)
    window.removeEventListener('pointermove', move, true)
    window.removeEventListener('pointerup', up, true)
    window.removeEventListener('pointercancel', up, true)
  }
}
