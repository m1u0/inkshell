import { CaptureUpdateAction, convertToExcalidrawElements, FONT_FAMILY, newElementWith, ROUNDNESS } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { BinaryFileData, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { CanvasCommand, CanvasRequest, CanvasResult, ElementSkeleton, Point, Rect, TutorMark } from '../../shared/types'
import { amount } from '../styles/tokens'
import { boxOf, tutorMark } from './elements'
import { union } from './geometry'
import { ring, underline } from './highlight'
import { boardColor } from './ink'
import { findSpot, type Room } from './placement'
import { boardOf, capture, viewportOf, wholeBoard } from './snapshot'

type Skeleton = NonNullable<Parameters<typeof convertToExcalidrawElements>[0]>[number]
type Insert<T extends CanvasCommand['type']> = Extract<CanvasCommand, { type: T }>

export interface Surroundings {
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
    label,
    source,
    createdAt: Date.now()
  })

  switch (command.type) {
    case 'insert-svg':
      return insertSvg(api, command, sign(command.kind, command.label, command.source, command.objectId), roomOn(api, around))
    case 'insert-elements':
      return insertElements(api, command, sign('elements', command.label, null, command.objectId), roomOn(api, around))
    case 'highlight':
      return highlight(api, command, sign('highlight', command.label, null, command.objectId))
    case 'remove':
      return remove(api, command.objectId)
  }
}

async function runCapture(api: ExcalidrawImperativeAPI, command: Insert<'capture'>): Promise<CanvasResult> {
  const area = command.area === 'viewport' ? viewportOf(api) : command.area === 'full' ? wholeBoard(api) : command.area
  // Read before drawing the image, so the two always describe the same moment.
  const board = boardOf(api)
  return { ok: true, type: 'capture', image: area && area.width > 0 && area.height > 0 ? await capture(api, area, command) : null, board }
}

function roomOn(api: ExcalidrawImperativeAPI, around: Surroundings): Room {
  const window = viewportOf(api)
  const top = amount('--row-bottom')
  const card = around.card()
  return {
    view: { ...window, y: window.y + top, height: window.height - top },
    marks: api.getSceneElements().map(boxOf),
    card: card && { ...card, x: card.x + window.x, y: card.y + window.y }
  }
}

function insertSvg(api: ExcalidrawImperativeAPI, command: Insert<'insert-svg'>, mark: TutorMark, room: Room): CanvasResult {
  const spot = findSpot(command, command.placement, room)
  const fileId = `tutor-${command.objectId}` as BinaryFileData['id']
  api.addFiles([{ id: fileId, mimeType: 'image/svg+xml', dataURL: svgUrl(command.svg), created: Date.now() }])
  return place(api, mark, [
    { type: 'image', fileId, status: 'saved', x: spot.x, y: spot.y, width: command.width * spot.scale, height: command.height * spot.scale } as Skeleton
  ])
}

/** One byte at a time: a large drawing is too long to pass as arguments. */
const svgUrl = (svg: string) =>
  `data:image/svg+xml;base64,${btoa(Array.from(new TextEncoder().encode(svg), (byte) => String.fromCharCode(byte)).join(''))}` as BinaryFileData['dataURL']

function insertElements(api: ExcalidrawImperativeAPI, command: Insert<'insert-elements'>, mark: TutorMark, room: Room): CanvasResult {
  const box = union(convertToExcalidrawElements(command.elements.map((element) => skeleton(element, 0, 0))).map(boxOf))!
  // Exact coordinates are for annotating, so they are kept even over the student's work.
  const spot = typeof command.placement === 'object' ? command.placement : findSpot(box, command.placement, room)
  return place(api, mark, command.elements.map((element) => skeleton(element, spot.x - box.x, spot.y - box.y)))
}

function skeleton(element: ElementSkeleton, dx: number, dy: number): Skeleton {
  const strokeColor = boardColor(element.color ?? 'ink')
  const base = { x: element.x + dx, y: element.y + dy, strokeColor, strokeWidth: INK_STROKE, roughness: 0 }
  if (element.type === 'text') {
    return { ...base, type: 'text', text: element.text, fontSize: element.fontSize ?? 18, fontFamily: FONT_FAMILY.Helvetica } as Skeleton
  }
  const label = element.label ? { label: { text: element.label, fontSize: 16, fontFamily: FONT_FAMILY.Helvetica, strokeColor } } : {}
  const strokeStyle = element.dashed ? 'dashed' : 'solid'
  if ('points' in element) return { ...base, ...label, strokeStyle, type: element.type, points: element.points } as unknown as Skeleton
  return { ...base, ...label, strokeStyle, type: element.type, width: element.width, height: element.height } as Skeleton
}

function highlight(api: ExcalidrawImperativeAPI, command: Insert<'highlight'>, mark: TutorMark): CanvasResult {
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
  const stale = (element: ExcalidrawElement) => {
    const old = tutorMark(element)
    return old?.kind === 'highlight' && old.turnId !== mark.turnId
  }
  return place(api, mark, shapes(), stale)
}

function remove(api: ExcalidrawImperativeAPI, objectId: string): CanvasResult {
  const elements = api.getSceneElements()
  if (!elements.some((element) => tutorMark(element)?.objectId === objectId)) {
    return elements.some((element) => element.id === objectId)
      ? { ok: false, code: 'not-yours', message: 'That is the student’s own work. You can only remove what you placed.' }
      : { ok: false, code: 'not-found', message: `Nothing on the board has the id ${objectId}. The student may have erased it.` }
  }
  api.updateScene({
    elements: api
      .getSceneElementsIncludingDeleted()
      .map((element) => (tutorMark(element)?.objectId === objectId ? newElementWith(element, { isDeleted: true }) : element)),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY
  })
  return { ok: true, type: 'removed', objectId }
}

/** Adds signed elements as one group and one undo step, fading them in. */
function place(
  api: ExcalidrawImperativeAPI,
  mark: TutorMark,
  skeletons: Skeleton[],
  clear: (element: ExcalidrawElement) => boolean = () => false
): CanvasResult {
  const added = convertToExcalidrawElements(skeletons).map((element) =>
    newElementWith(element, { groupIds: [mark.objectId], customData: { inkshell: mark } })
  )
  const before = api.getSceneElementsIncludingDeleted().map((element) => (clear(element) ? newElementWith(element, { isDeleted: true }) : element))
  api.updateScene({ elements: [...before, ...added], captureUpdate: CaptureUpdateAction.IMMEDIATELY })
  fadeIn(api, new Set(added.map((element) => element.id)))
  return {
    ok: true,
    type: 'placed',
    objectId: mark.objectId,
    elementIds: added.map((element) => element.id),
    bounds: union(added.map(boxOf))!
  }
}

/** A short fade so the eye finds what arrived. It is not part of the undo history, and it is never saved half done. */
function fadeIn(api: ExcalidrawImperativeAPI, ids: Set<string>) {
  if (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const length = amount('--t-mark')
  const start = performance.now()
  let over = false
  const show = (part: number) => {
    over = part >= 1
    api.updateScene({
      elements: api
        .getSceneElementsIncludingDeleted()
        .map((element) => (ids.has(element.id) ? newElementWith(element, { opacity: Math.round(part * 100) }) : element)),
      captureUpdate: CaptureUpdateAction.NEVER
    })
  }
  const step = () => {
    if (over) return
    // A stroke that starts mid-fade must not be disturbed, so the fade finishes at once.
    show(api.getAppState().cursorButton === 'down' ? 1 : Math.min(1, (performance.now() - start) / length))
    requestAnimationFrame(step)
  }
  step()
  // Frames stop when the window is hidden. This does not.
  setTimeout(() => over || show(1), length * 2)
}
