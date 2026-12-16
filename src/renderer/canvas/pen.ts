import { mutateElement } from '@excalidraw/excalidraw'
import type { ExcalidrawFreeDrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { Point } from '../../shared/types'
import { amount } from '../styles/tokens'
import { isNearlyStraight, straightLine } from './straighten'

type Local = ExcalidrawFreeDrawElement['points'][number]

interface PenEvents {
  onDown(): void
  onUp(): void
  /** A finished stroke, after Excalidraw has committed it. */
  onStroke(stroke: ExcalidrawFreeDrawElement): void
}

/**
 * Sits in front of Excalidraw's own pointer handling and adds what a pen needs:
 * the side button erases, and holding still at the end of a line straightens it.
 */
export function attachPen(host: HTMLElement, api: ExcalidrawImperativeAPI, events: PenEvents): () => void {
  let pointer: number | null = null
  let hold = 0
  let straight = false
  let last: Point = [0, 0]

  const live = (): ExcalidrawFreeDrawElement | null => {
    const element = api.getAppState().newElement
    return element?.type === 'freedraw' ? element : null
  }

  const drawStraight = (clientX: number, clientY: number) => {
    const stroke = live()
    if (!stroke) return
    const { scrollX, scrollY, offsetLeft, offsetTop } = api.getAppState()
    const end: Point = [clientX - offsetLeft - scrollX - stroke.x, clientY - offsetTop - scrollY - stroke.y]
    const points = straightLine([0, 0], end) as unknown as Local[]
    const pressure = stroke.pressures.length ? stroke.pressures.reduce((a, b) => a + b) / stroke.pressures.length : 0.5
    mutateElement(stroke, { points, pressures: stroke.simulatePressure ? [] : points.map(() => pressure) })
    api.updateScene({ appState: { newElement: stroke } })
  }

  const down = (event: PointerEvent) => {
    if (!(event.target instanceof HTMLCanvasElement)) return
    if (event.button === 2) {
      // Excalidraw already erases for button 5, the far end of a pen. Make the side button say the same.
      event.stopImmediatePropagation()
      event.preventDefault()
      const { pointerId, pointerType, clientX, clientY, pressure, isPrimary } = event
      const eraser = { pointerId, pointerType, clientX, clientY, pressure, isPrimary, button: 5, buttons: 32, bubbles: true, cancelable: true }
      event.target.dispatchEvent(new PointerEvent('pointerdown', eraser))
      return
    }
    if (pointer !== null || (event.button !== 0 && event.button !== 5)) return
    pointer = event.pointerId
    straight = false
    host.dataset.erasing = String(event.button === 5)
    last = [event.clientX, event.clientY]
    events.onDown()
  }

  const move = (event: PointerEvent) => {
    if (event.pointerId !== pointer) return
    const moved = Math.hypot(event.clientX - last[0], event.clientY - last[1])
    if (straight) {
      // Excalidraw would add a wobbly point; the line follows the pen instead.
      event.stopImmediatePropagation()
      if (moved < 4) return
      last = [event.clientX, event.clientY]
      drawStraight(event.clientX, event.clientY)
      return
    }
    if (moved < 1.5) return
    last = [event.clientX, event.clientY]
    clearTimeout(hold)
    hold = window.setTimeout(() => {
      const stroke = live()
      if (!stroke || !isNearlyStraight(stroke.points as unknown as Point[])) return
      straight = true
      drawStraight(last[0], last[1])
    }, amount('--t-straighten'))
  }

  const up = (event: PointerEvent) => {
    if (event.pointerId !== pointer) return
    clearTimeout(hold)
    const stroke = live()
    const line = straight && stroke ? stroke.points : null
    pointer = null
    straight = false
    host.dataset.erasing = 'false'
    events.onUp()
    if (!stroke) return
    // Excalidraw finishes the stroke in its own listener, which runs after this one.
    setTimeout(() => {
      const done = api.getSceneElements().find((element) => element.id === stroke.id)
      if (done?.type !== 'freedraw') return
      if (line && done.points.length !== line.length) {
        // It appends the raw lift-off point. Take that back off the straight line.
        mutateElement(done, { points: line, pressures: done.simulatePressure ? [] : done.pressures.slice(0, line.length) })
      }
      events.onStroke(done)
    })
  }

  const noMenu = (event: Event) => {
    event.preventDefault()
    event.stopImmediatePropagation()
  }

  host.addEventListener('pointerdown', down, true)
  host.addEventListener('contextmenu', noMenu, true)
  window.addEventListener('pointermove', move, true)
  window.addEventListener('pointerup', up, true)
  window.addEventListener('pointercancel', up, true)
  return () => {
    clearTimeout(hold)
    host.removeEventListener('pointerdown', down, true)
    host.removeEventListener('contextmenu', noMenu, true)
    window.removeEventListener('pointermove', move, true)
    window.removeEventListener('pointerup', up, true)
    window.removeEventListener('pointercancel', up, true)
  }
}
