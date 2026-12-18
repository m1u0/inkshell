import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI, NormalizedZoomValue } from '@excalidraw/excalidraw/types'
import type { ZoomAction } from '../../shared/types'
import { boundedScroll, nextZoom, zoomAt } from './view'
import { contentOf } from './snapshot'

function moveBy(api: ExcalidrawImperativeAPI, dx: number, dy: number) {
  const { scrollX, scrollY, zoom, width, height } = api.getAppState()
  const view = { width, height, zoom, scrollX: scrollX + dx / zoom.value, scrollY: scrollY + dy / zoom.value }
  api.updateScene({ appState: boundedScroll(view, contentOf(api)), captureUpdate: CaptureUpdateAction.NEVER })
}

export function zoomBoard(api: ExcalidrawImperativeAPI, action: ZoomAction | number, pointer?: WheelEvent) {
  const state = api.getAppState()
  const x = pointer ? pointer.clientX - state.offsetLeft : state.width / 2
  const y = pointer ? pointer.clientY - state.offsetTop : state.height / 2
  const target = typeof action === 'number' ? action : nextZoom(state.zoom.value, action)
  const change = zoomAt(state, target, x, y)
  if (change.zoom.value === state.zoom.value) return
  const scroll = boundedScroll({ width: state.width, height: state.height, ...change }, contentOf(api))
  api.updateScene({
    appState: { ...scroll, zoom: { value: change.zoom.value as NormalizedZoomValue } },
    captureUpdate: CaptureUpdateAction.NEVER
  })
}

/** Two-finger scrolling, the Pan tool and Space-drag move the paper. Chromium sends a pinch as Ctrl-wheel. */
export function attachPan(host: HTMLElement, api: ExcalidrawImperativeAPI, isInking: () => boolean, isPanTool: () => boolean): () => void {
  let space = false
  let grip: { id: number; x: number; y: number } | null = null
  const show = () => (host.dataset.pan = grip ? 'dragging' : space ? 'ready' : 'off')

  const wheel = (event: WheelEvent) => {
    event.preventDefault()
    event.stopImmediatePropagation()
    if (isInking() || grip) return
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? host.clientHeight : 1
    if (event.ctrlKey || event.metaKey) {
      const factor = Math.exp(-event.deltaY * unit * (event.ctrlKey ? 0.01 : 0.003))
      zoomBoard(api, api.getAppState().zoom.value * factor, event)
    } else moveBy(api, -event.deltaX * unit, -event.deltaY * unit)
  }

  const shortcuts: Record<string, ZoomAction> = { '+': 'zoom-in', '=': 'zoom-in', '-': 'zoom-out', '0': 'zoom-reset' }
  const keydown = (event: KeyboardEvent) => {
    // Handle shortcuts delivered directly to the focused reply box, too.
    if ((event.metaKey || event.ctrlKey) && !event.altKey) {
      const action = shortcuts[event.key]
      if (!action) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (!isInking() && !grip) zoomBoard(api, action)
      return
    }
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
    if (event.button !== 0 || (!space && !isPanTool())) return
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
