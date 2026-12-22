import { CaptureUpdateAction, convertToExcalidrawElements, FONT_FAMILY, newElementWith, ROUNDNESS } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { BinaryFileData, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { CanvasCommand, CanvasRequest, CanvasResult, ElementSkeleton, Point, Rect, TutorMark } from '../../shared/types'
import { amount } from '../styles/tokens'
import { boxOf, tutorMark } from './elements'
import { contains, overlaps, union } from './geometry'
import { ring, underline } from './highlight'
import { boardColor } from './ink'
import { removeElements } from './lasso'
import { typeset } from './typeset'
import { findSpot, WRITING_ROOM, type Room } from './placement'
import { screenToBoard, viewport } from './view'
import { boardOf, capture, viewportOf, wholeBoard } from './snapshot'

type Skeleton = NonNullable<Parameters<typeof convertToExcalidrawElements>[0]>[number]
type Insert<T extends CanvasCommand['type']> = Extract<CanvasCommand, { type: T }>

interface Surroundings {
  /** The card, in window coordinates. */
  card(): Rect | null
  /** Resolves when the student has stopped writing. */
  penRests(): Promise<void>
  /** False once nobody waits for this drawing any more. */
  isWanted(): boolean
}

const MARK_STROKE = 1.75
const INK_STROKE = 1.75

/** Carries out one of the tutor's canvas commands on the live board. Every change is one undo step. */
export async function runCommand(api: ExcalidrawImperativeAPI, request: CanvasRequest, around: Surroundings): Promise<CanvasResult> {
  const { command } = request
  if (command.type === 'capture') return runCapture(api, command)

  await around.penRests()
  if (!around.isWanted()) return { ok: false, code: 'failed', message: 'The turn is over, so nothing was drawn.' }
  const sign = (kind: TutorMark['kind'], label: string | null, source: string | null, objectId: string): TutorMark => ({
    author: 'tutor',
    objectId,
    kind,
    turnId: request.turnId ?? '',
    ...(command.type === 'highlight' && { attemptId: command.attemptId }),
    label,
    source,
    createdAt: Date.now()
  })

  switch (command.type) {
    case 'place': {
      const mark = sign(command.kind, command.label, command.content ?? command.figure?.svg ?? null, command.objectId)
      return insertSvg(api, command, { ...mark, role: command.role }, roomOn(api, around, command.role === 'problem'))
    }
    case 'insert-elements':
      return insertElements(api, command, sign('elements', command.label, null, command.objectId), roomOn(api, around))
    case 'highlight':
      return highlight(api, command, sign('highlight', command.label, null, command.objectId), roomOn(api, around))
    case 'remove':
      if (command.selection?.length) {
        const current = new Map(boardOf(api).marks.map((m) => [m.id, m]))
        for (const { id, version, bounds } of command.selection) {
          const live = current.get(id)
          if (live?.author !== 'student' || live.kind !== 'ink' || live.version !== version ||
              !contains(bounds, live.bounds) || !contains(live.bounds, bounds)) {
            return { ok: false, code: 'failed', message: 'The selection changed. Nothing was erased.' }
          }
        }
        removeElements(api, command.selection.map((m) => m.id))
        return { ok: true, type: 'removed', objectId: command.objectId }
      }
      return remove(api, command.objectId)
  }
}

async function runCapture(api: ExcalidrawImperativeAPI, command: Insert<'capture'>): Promise<CanvasResult> {
  const area = command.area === 'viewport' ? viewportOf(api) : command.area === 'full' ? wholeBoard(api) : command.area
  // Read before drawing the image, so the two always describe the same moment.
  const board = boardOf(api)
  return { ok: true, type: 'capture', image: area && (await capture(api, area, command)), board }
}

/** A new problem leaves room to answer the one before it. An explanation goes right under it, where a tutor would write it. */
function roomOn(api: ExcalidrawImperativeAPI, around: Surroundings, problem = false): Room {
  const state = api.getAppState()
  const window = viewport(state)
  const top = amount('--row-bottom') / state.zoom.value
  const card = around.card()
  return {
    view: { ...window, y: window.y + top, height: window.height - top },
    marks: api.getSceneElements().map(element => {
      const box = boxOf(element)
      return problem && tutorMark(element)?.role === 'problem' ? { ...box, height: box.height + WRITING_ROOM } : box
    }),
    card: card && screenToBoard(card, state)
  }
}

function insertSvg(api: ExcalidrawImperativeAPI, command: Insert<'place'>, mark: TutorMark, room: Room): CanvasResult {
  const vector = typeset(command, room.view.width - 32)
  const spot = findSpot(vector, command.placement, room, command.role === 'problem')
  const fileId = `tutor-${command.objectId}` as BinaryFileData['id']
  api.addFiles([{ id: fileId, mimeType: 'image/svg+xml', dataURL: svgUrl(vector.svg), created: Date.now() }])
  return place(api, mark, room, convertToExcalidrawElements([
    { type: 'image', fileId, status: 'saved', x: spot.x, y: spot.y, width: vector.width * spot.scale, height: vector.height * spot.scale } as Skeleton
  ]))
}

/** One byte at a time: a large drawing is too long to pass as arguments. */
const svgUrl = (svg: string) =>
  `data:image/svg+xml;base64,${btoa(Array.from(new TextEncoder().encode(svg), (byte) => String.fromCharCode(byte)).join(''))}` as BinaryFileData['dataURL']

function insertElements(api: ExcalidrawImperativeAPI, command: Insert<'insert-elements'>, mark: TutorMark, room: Room): CanvasResult {
  const elements = convertToExcalidrawElements(command.elements.map(skeleton))
  const box = union(elements.map(boxOf))!
  // Shapes at exact coordinates are drawn onto the work, so they stay with it even under the card.
  const spot = findSpot(box, command.placement, typeof command.placement === 'object' ? { ...room, card: null } : room)
  // Transform the measured group, including bound labels. Rebuilding smaller
  // skeletons would let Excalidraw reflow the text outside the chosen spot.
  const { scale } = spot
  const placed = elements.map((element) => newElementWith(element, {
    x: spot.x + (element.x - box.x) * scale,
    y: spot.y + (element.y - box.y) * scale,
    width: element.width * scale,
    height: element.height * scale,
    ...(element.type === 'text' && { fontSize: element.fontSize * scale }),
    ...('points' in element && { points: element.points.map(([x, y]) => [x * scale, y * scale] as typeof element.points[number]) })
  }))
  return place(api, mark, room, placed)
}

function skeleton(element: ElementSkeleton): Skeleton {
  const strokeColor = boardColor(element.color ?? 'ink')
  const base = { x: element.x, y: element.y, strokeColor, strokeWidth: INK_STROKE, roughness: 0 }
  if (element.type === 'text') {
    return { ...base, type: 'text', text: element.text, fontSize: element.fontSize ?? 18, fontFamily: FONT_FAMILY.Helvetica } as Skeleton
  }
  const label = element.label ? { label: { text: element.label, fontSize: 16, fontFamily: FONT_FAMILY.Helvetica, strokeColor } } : {}
  const strokeStyle = element.dashed ? 'dashed' : 'solid'
  if ('points' in element) {
    // Only arrows support bound text. A headless arrow is a labeled line.
    const line = element.type === 'line' && element.label ? { type: 'arrow', endArrowhead: null } : { type: element.type }
    return { ...base, ...label, ...line, strokeStyle, points: element.points } as unknown as Skeleton
  }
  return { ...base, ...label, strokeStyle, type: element.type, width: element.width, height: element.height } as Skeleton
}

function highlight(api: ExcalidrawImperativeAPI, command: Insert<'highlight'>, mark: TutorMark, room: Room): CanvasResult {
  const stroke = { strokeColor: boardColor('mark'), strokeWidth: MARK_STROKE, roughness: 0 }
  const through = (points: Point[], extra: object): Skeleton => {
    const [x, y] = points[0]!
    return {
      ...stroke,
      type: 'line',
      x,
      y,
      points: points.map(([px, py]) => [px - x, py - y]),
      roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
      ...extra
    } as unknown as Skeleton
  }
  const wash = { strokeColor: 'transparent', backgroundColor: boardColor('wash'), fillStyle: 'solid' }

  const shapes = (): Skeleton[] => {
    if (command.style === 'underline') return [through(underline(command.target), {})]
    if (command.style === 'box') {
      const { x, y, width, height } = command.target
      return [
        {
          ...stroke,
          type: 'rectangle',
          x: x - 8,
          y: y - 8,
          width: width + 16,
          height: height + 16,
          backgroundColor: boardColor('wash'),
          fillStyle: 'solid',
          roundness: { type: ROUNDNESS.ADAPTIVE_RADIUS }
        } as Skeleton
      ]
    }
    const loop = ring(command.target)
    return [through([...loop.slice(0, -2), loop[0]!], wash), through(loop, {})]
  }
  // Amber always means the current question, so marks from earlier turns make way.
  return place(api, mark, room, convertToExcalidrawElements(shapes()))
}

function remove(api: ExcalidrawImperativeAPI, objectId: string): CanvasResult {
  const elements = api.getSceneElements()
  const ids = elements.filter((element) => tutorMark(element)?.objectId === objectId).map((element) => element.id)
  if (!ids.length) {
    return elements.some((element) => element.id === objectId)
      ? { ok: false, code: 'not-yours', message: 'Student ink must be explicitly selected for erasure.' }
      : { ok: false, code: 'not-found', message: `Nothing on the board has the id ${objectId}. The student may have erased it.` }
  }
  removeElements(api, ids)
  return { ok: true, type: 'removed', objectId }
}

/** Adds signed elements as one group and one undo step, fading them in. */
function place(
  api: ExcalidrawImperativeAPI,
  mark: TutorMark,
  room: Room,
  elements: readonly ExcalidrawElement[]
): CanvasResult {
  const added = elements.map((element) =>
    newElementWith(element, { groupIds: [mark.objectId], customData: { inkshell: mark } })
  )
  const replaced = new Set<string>()
  const before = api.getSceneElementsIncludingDeleted().map((element) => {
    if (mark.kind !== 'highlight' || element.isDeleted) return element
    const old = tutorMark(element)
    if (old?.kind !== 'highlight' || (old.turnId === mark.turnId && old.attemptId === mark.attemptId)) return element
    replaced.add(old.objectId)
    return newElementWith(element, { isDeleted: true })
  })
  const bounds = union(added.map(boxOf))!
  api.updateScene({ elements: [...before, ...added], captureUpdate: CaptureUpdateAction.IMMEDIATELY })
  fadeIn(api, new Set(added.map((element) => element.id)))
  return {
    ok: true,
    type: 'placed',
    objectId: mark.objectId,
    elementIds: added.map((element) => element.id),
    bounds,
    fullyInView: contains(room.view, bounds) && !(room.card && overlaps(room.card, bounds)),
    replacedObjectIds: [...replaced]
  }
}

/** A short fade so the eye finds what arrived. It is not part of the undo history, and it is never saved half done. */
function fadeIn(api: ExcalidrawImperativeAPI, ids: Set<string>) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const length = amount('--t-mark')
  const start = performance.now()
  const step = () => {
    const part = Math.min(1, (performance.now() - start) / length)
    api.updateScene({
      elements: api
        .getSceneElementsIncludingDeleted()
        .map((element) => (ids.has(element.id) ? newElementWith(element, { opacity: Math.round(part * 100) }) : element)),
      captureUpdate: CaptureUpdateAction.NEVER
    })
    if (part < 1) requestAnimationFrame(step)
  }
  step()
}
