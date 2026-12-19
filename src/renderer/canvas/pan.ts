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
  let wheelDx = 0
  let wheelDy = 0
  let wheelScale = 1
  let wheelPointer: { clientX: number; clientY: number } | undefined
  let wheelFrame = 0
  const show = () => (host.dataset.pan = grip ? 'dragging' : space ? 'ready' : 'off')
  const clearWheel = () => {
    cancelAnimationFrame(wheelFrame)
    wheelFrame = 0
    wheelDx = 0
    wheelDy = 0
    wheelScale = 1
  }
  const flushWheel = () => {
    wheelFrame = 0
    if (isInking() || grip) return clearWheel()
    const dx = wheelDx
    const dy = wheelDy
    const scale = wheelScale
    const pointer = wheelPointer
    wheelDx = 0
    wheelDy = 0
    wheelScale = 1
    if (scale === 1) {
      if (dx || dy) moveBy(api, dx, dy)
      return
    }
    const state = api.getAppState()
    const x = pointer ? pointer.clientX - state.offsetLeft : state.width / 2
    const y = pointer ? pointer.clientY - state.offsetTop : state.height / 2
    const change = zoomAt(state, state.zoom.value * scale, x, y)
    const zoomed = change.zoom.value !== state.zoom.value
    if (!zoomed && !dx && !dy) return
    const next = zoomed ? change : { scrollX: state.scrollX, scrollY: state.scrollY, zoom: state.zoom }
    const scroll = boundedScroll(
      { width: state.width, height: state.height, zoom: next.zoom, scrollX: next.scrollX + dx / next.zoom.value, scrollY: next.scrollY + dy / next.zoom.value },
      contentOf(api)
    )
    if (zoomed) {
      api.updateScene({
        appState: { ...scroll, zoom: { value: next.zoom.value as NormalizedZoomValue } },
        captureUpdate: CaptureUpdateAction.NEVER
      })
    } else {
      api.updateScene({ appState: scroll, captureUpdate: CaptureUpdateAction.NEVER })
    }
  }

  const wheel = (event: WheelEvent) => {
    event.preventDefault()
    event.stopImmediatePropagation()
    if (isInking() || grip) return
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? host.clientHeight : 1
    if (event.ctrlKey || event.metaKey) {
      wheelScale *= Math.exp(-event.deltaY * unit * (event.ctrlKey ? 0.01 : 0.003))
      wheelPointer = { clientX: event.clientX, clientY: event.clientY }
    } else {
      wheelDx -= event.deltaX * unit
      wheelDy -= event.deltaY * unit
    }
    if (!wheelFrame) wheelFrame = requestAnimationFrame(flushWheel)
  }

  const shortcuts: Record<string, ZoomAction> = { '+': 'zoom-in', '=': 'zoom-in', '-': 'zoom-out', '0': 'zoom-reset' }
  const keydown = (event: KeyboardEvent) => {
    // Handle shortcuts delivered directly to the focused reply box, too.
    if ((event.metaKey || event.ctrlKey) && !event.altKey) {
      const action = shortcuts[event.key]
      if (!action) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (!isInking() && !grip) {
        clearWheel()
        zoomBoard(api, action)
      }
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
    cancelAnimationFrame(wheelFrame)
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
