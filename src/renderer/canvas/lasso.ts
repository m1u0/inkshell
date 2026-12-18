import { CaptureUpdateAction, newElementWith, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { Point, Rect } from '../../shared/types'
import { boxOf, marksOf } from './elements'
import { distanceTo, grow, union } from './geometry'
import { insidePolygon, type Loop } from './pointing'

/** How much of something must be inside the loop for it to count. */
const ENOUGH = 0.6
/** How close a tap must be to something to pick it up. */
const REACH = 12
/** Less movement than this is a tap. */
const TAP = 5

interface LassoEvents {
  isActive(): boolean
  current(): Loop | null
  onDown(): void
  onUp(): void
  /** Draws the loop right away, without waiting for React. */
  draw(path: readonly Point[]): void
  onSelect(loop: Loop | null): void
  /** A tap on empty paper: the student is finished selecting. */
  onDone(): void
}

/** Things being dragged, and where each one was. */
interface Moving {
  loop: Loop
  start: Map<string, ExcalidrawElement>
}

/** What the loop holds. Anything drawn as a group comes along whole. */
function caughtBy(path: readonly Point[], elements: readonly ExcalidrawElement[]): string[] {
  const inside = elements.filter((element) => {
    const marks = [...marksOf([element])]
    return marks.filter((mark) => insidePolygon(mark, path)).length >= marks.length * ENOUGH
  })
  return withGroups(inside, elements)
}

function withGroups(chosen: readonly ExcalidrawElement[], elements: readonly ExcalidrawElement[]): string[] {
  const groups = new Set(chosen.flatMap((element) => element.groupIds))
  const ids = new Set(chosen.map((element) => element.id))
  return elements.filter((element) => ids.has(element.id) || element.groupIds.some((group) => groups.has(group))).map((element) => element.id)
}

/** A loop with round corners around a box, for things picked with a tap. */
function around(box: Rect): Point[] {
  const { x, y, width, height } = grow(box, 12)
  const r = Math.min(16, width / 2, height / 2)
  const corners: [number, number, number][] = [
    [x + width - r, y + r, -Math.PI / 2],
    [x + width - r, y + height - r, 0],
    [x + r, y + height - r, Math.PI / 2],
    [x + r, y + r, Math.PI]
  ]
  return corners.flatMap(([cx, cy, from]) => [0, 1, 2, 3, 4].map((i): Point => [cx + r * Math.cos(from + (i * Math.PI) / 8), cy + r * Math.sin(from + (i * Math.PI) / 8)]))
}

/** Selecting: draw around things, then drag inside the loop to move them. */
export function attachLasso(host: HTMLElement, api: ExcalidrawImperativeAPI, events: LassoEvents): () => void {
  let gesture: { id: number; from: Point; path: Point[]; moving: Moving | null; moved: boolean } | null = null

  const at = (event: PointerEvent): Point => {
    const { x, y } = viewportCoordsToSceneCoords(event, api.getAppState())
    return [x, y]
  }

  const replace = (moving: Moving, change: (start: ExcalidrawElement) => ExcalidrawElement, captureUpdate: 'IMMEDIATELY' | 'EVENTUALLY') =>
    api.updateScene({
      elements: api.getSceneElementsIncludingDeleted().map((element) => {
        const start = moving.start.get(element.id)
        return start ? change(start) : element
      }),
      captureUpdate: CaptureUpdateAction[captureUpdate]
    })

  const shift = ([x, y]: Point, moving: Moving, from: Point, isDrop: boolean): Point[] => {
    const dx = x - from[0]
    const dy = y - from[1]
    // Excalidraw only records a change to elements it last saw committed. So the drop first puts
    // everything back, then moves it once: one undo step that covers the whole drag.
    if (isDrop) replace(moving, (start) => start, 'EVENTUALLY')
    replace(moving, (start) => newElementWith(start, { x: start.x + dx, y: start.y + dy }), isDrop ? 'IMMEDIATELY' : 'EVENTUALLY')
    return moving.loop.path.map(([px, py]) => [px + dx, py + dy])
  }

  /** What is selected can be picked up, and the pointer says so. */
  const grabbable = (point: Point): Loop | null => {
    const loop = events.current()
    return loop?.ids && insidePolygon(point, loop.path) ? loop : null
  }

  const down = (event: PointerEvent) => {
    if (!events.isActive() || event.button !== 0 || gesture) return
    event.stopImmediatePropagation()
    event.preventDefault()
    host.setPointerCapture(event.pointerId)
    const from = at(event)
    const grabbed = grabbable(from)
    const held = new Set(grabbed?.ids)
    gesture = {
      id: event.pointerId,
      from,
      path: [from],
      moving: grabbed && { loop: grabbed, start: new Map(api.getSceneElements().filter((element) => held.has(element.id)).map((element) => [element.id, element])) },
      moved: false
    }
    host.dataset.grip = grabbed ? 'dragging' : 'off'
    events.onDown()
  }

  const move = (event: PointerEvent) => {
    if (!gesture && events.isActive()) host.dataset.grip = grabbable(at(event)) ? 'ready' : 'off'
    if (event.pointerId !== gesture?.id) return
    const point = at(event)
    if (!gesture.moved && Math.hypot(point[0] - gesture.from[0], point[1] - gesture.from[1]) < TAP / api.getAppState().zoom.value) return
    gesture.moved = true
    if (gesture.moving) events.draw(shift(point, gesture.moving, gesture.from, false))
    else {
      gesture.path.push(point)
      events.draw(gesture.path)
    }
  }

  const up = (event: PointerEvent) => {
    if (event.pointerId !== gesture?.id) return
    const { moved, moving, from, path } = gesture
    gesture = null
    host.dataset.grip = moving ? 'ready' : 'off'
    events.onUp()
    const elements = api.getSceneElements()

    if (moving) {
      if (moved) events.onSelect({ ids: moving.loop.ids, path: shift(at(event), moving, from, true) })
      return
    }
    if (moved) {
      const ids = caughtBy(path, elements)
      if (!ids.length) events.draw([])
      events.onSelect(ids.length ? { path, ids } : null)
      return
    }
    const reach = REACH / api.getAppState().zoom.value
    const near = elements.findLast((element) => {
      if (distanceTo(boxOf(element), ...from) > reach) return false
      return element.type !== 'freedraw' || [...marksOf([element])].some(([x, y]) => Math.hypot(x - from[0], y - from[1]) < reach)
    })
    if (!near) {
      events.onSelect(null)
      events.onDone()
      return
    }
    const ids = withGroups([near], elements)
    events.onSelect({ ids, path: around(union(elements.filter((element) => ids.includes(element.id)).map(boxOf))!) })
  }

  host.addEventListener('pointerdown', down, true)
  window.addEventListener('pointermove', move, true)
  window.addEventListener('pointerup', up, true)
  window.addEventListener('pointercancel', up, true)
  return () => {
    host.removeEventListener('pointerdown', down, true)
    window.removeEventListener('pointermove', move, true)
    window.removeEventListener('pointerup', up, true)
    window.removeEventListener('pointercancel', up, true)
  }
}

export function removeElements(api: ExcalidrawImperativeAPI, ids: readonly string[]): void {
  const gone = new Set(ids)
  api.updateScene({
    elements: api.getSceneElementsIncludingDeleted().map((element) => (gone.has(element.id) ? newElementWith(element, { isDeleted: true }) : element)),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY
  })
}
