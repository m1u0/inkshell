/**
 * ACP prompt format. Optional prior transcript, then a single text block like
 * the example below, then PNG blocks in numbered order. All board rectangles
 * are [left,top,width,height] in board units, y down. Right and bottom are
 * exclusive. Image pixels (u,v) start at the top left. Each image supplies
 * its own exact mapping. Omit absent lines. New and Changed list student
 * regions in writing order. Moved reports a drag from the old rect to the new rect.
 * Tutor objects use one line per logical object (kind, id, optional quoted
 * label, bounds); Removed tutor lists ones that disappeared. No stroke IDs.
 * Images are overview, work, or close-up. In overview and work images, previously
 * seen ink may be faded (explicitly labeled). A close-up shows the student's
 * temporary dashed loop and comes last. No image is attached when unchanged
 * and unpointed. Capture unavailable means use words or inspect if needed.
 *
 * [Canvas Context]
 * Viewport [0,0,1200,800]
 * New [200,180,320,44]
 * Changed [220,112,14,20]
 * Erased [212,112,14,20]
 * Moved ink [50,20,60,30] to [180,20,60,30]
 * Removed tutor highlight abc [210,110,20,30]
 * Tutor math def "Initial condition" [500,40,200,70]
 * Circled [220,112,60,30]
 * Image 1 work (older ink faded) [140,80,440,180] 880x360 px. x=140+u*440/880 y=80+v*180/360
 * Image 2 close-up [180,72,140,110] 280x220 px. x=180+u*140/280 y=72+v*110/220
 * Current canvas: use ServerName="inkshell-canvas-2" exactly, even if earlier calls failed.
 *
 * [Student]
 * Why does this change sign?
 */
import { z } from 'zod'
import { boardMarkSchema } from '../../shared/schemas'
import type {
  BoardMark,
  BoardState,
  CanvasCommand,
  CanvasResult,
  Message,
  Png,
  Provider,
  Rect,
  TurnRequest
} from '../../shared/types'
import { canvasName } from './prompts'
import { chooseCrops, contains, DETAIL_PIXELS, diffBoard, objects, writingGroups, type Changes, type Crop } from './vision'

export type TutorMode = 'socratic' | 'partner'
export type CanvasToolName =
  | 'canvas_inspect'
  | 'canvas_place'
  | 'canvas_insert_elements'
  | 'canvas_highlight'
  | 'canvas_remove'

export const memorySchema = z.object({
  sessionId: z.string(),
  marks: z.array(boardMarkSchema),
  age: z.int().min(-1), // -1 requests a fresh overview after compaction.
  usage: z.number().optional()
})
export type Memory = z.infer<typeof memorySchema>

interface Picture {
  image: Png
  crop: Crop
}

const rect = ({ x, y, width, height }: Rect) =>
  JSON.stringify([x, y, width, height].map((n) => Number(n.toFixed(2))))

export function describeImage({ area, width, height }: Png) {
  return (
    JSON.stringify([area.x, area.y, area.width, area.height]) +
    ' ' +
    width +
    'x' +
    height +
    ' px. x=' +
    area.x +
    '+u*' +
    area.width +
    '/' +
    width +
    ' y=' +
    area.y +
    '+v*' +
    area.height +
    '/' +
    height
  )
}

export function seenInk(memory?: Memory) {
  return Object.fromEntries((memory?.marks ?? []).filter(m => m.author === 'student' && m.kind === 'ink').map(m => [m.id, m.version]))
}

function activeProblem(board: BoardState) {
  const problems = board.marks.filter(m => m.author === 'tutor' && m.role === 'problem' && m.objectId)
  const active = problems.find(m => m.objectId === board.activeProblemId) ?? problems.at(-1)
  if (!active) return []
  // Quote board material, even line breaks. Never include the diagram XML.
  return ['Active problem ' + JSON.stringify({ objectId: active.objectId, label: active.label, content: active.content })]
}

function tutorObject(mark: BoardMark) {
  return [mark.role, mark.kind, mark.objectId, mark.label && JSON.stringify(mark.label), rect(mark.bounds)]
    .filter(Boolean)
    .join(' ')
}

export function layoutHeader(board: BoardState) {
  return [
    'Viewport ' + rect(board.viewport),
    ...activeProblem(board),
    ...[...objects(board.marks).values()].map((mark) => 'Tutor ' + tutorObject(mark))
  ]
}

export function selectedInk({ board, pointing, text }: TurnRequest) {
  // A silent check can point at selected strokes, but cannot request erasure.
  if (!text.trim() || !pointing?.selection?.length) return []
  const ids = new Set(pointing.selection)
  return board.marks.filter((mark) => mark.author === 'student' && mark.kind === 'ink' && ids.has(mark.id))
}

function canvasHeader(
  request: TurnRequest,
  changes: Changes,
  pictures: Picture[],
  unavailable: boolean
) {
  const lines = ['[Canvas Context]', 'Viewport ' + rect(request.board.viewport)]
  for (const [name, marks] of [
    ['New', changes.added],
    ['Changed', changes.changed],
    ['Erased', changes.erased]
  ] as const) {
    if (!marks.length) continue
    const regions = writingGroups(marks)
    lines.push(name + ' ' + (regions.length > 16 ? '… ' : '') + regions.slice(-16).map(rect).join(' '))
  }
  for (const move of changes.moved) {
    lines.push('Moved ' + (move.objectId ?? 'ink') + ' ' + rect(move.from) + ' to ' + rect(move.to))
  }
  for (const mark of changes.removedTutor) lines.push('Removed tutor ' + tutorObject(mark))
  if (lines.length === 2 && !pictures.length)
    lines.push(changes.known.length || changes.tutor.size ? 'No new student work.' : 'Empty board.')
  for (const mark of changes.tutor.values()) lines.push('Tutor ' + tutorObject(mark))
  lines.push(...activeProblem(request.board))
  if (request.pointing) lines.push('Circled ' + rect(request.pointing.bounds))
  if (selectedInk(request).length) lines.push('Selected ink available as objectId="selection" for requested erasure.')
  if (unavailable) lines.push('Capture unavailable for part or all of the board.')
  pictures.forEach(({ image, crop }, i) => {
    const faded = crop.faint?.length ? ' (older ink faded)' : ''
    lines.push('Image ' + (i + 1) + ' ' + crop.kind + faded + ' ' + describeImage(image))
  })
  return lines.join('\n')
}

// Reconcile the pixels with the state captured at the same instant. A mark
// may have disappeared or moved while the request crossed the IPC boundary.
export function recordCapture(
  seen: Map<string, BoardMark>,
  result: Extract<CanvasResult, { type: 'capture' }>,
  requested: Rect | 'viewport' | 'full',
  observed?: Map<string, BoardMark>
) {
  const { board, image } = result
  if (!image && requested === 'full') {
    seen.clear()
    return
  }
  const area = image?.area ?? (typeof requested === 'string' ? board.viewport : requested)
  const ids = new Set(board.marks.map((mark) => mark.id))
  for (const [id, mark] of observed ?? seen) {
    if (!ids.has(id) && contains(area, mark.bounds)) {
      seen.delete(id)
      observed?.delete(id)
    }
  }
  // A thumbnail can establish where writing is without showing what it says.
  // Report it now, but leave it eligible for a detail crop on the next turn.
  const resolution = image ? Math.max(image.width, image.height) : 0
  const legible = resolution >= 0.9 * Math.max(area.width, area.height)
  for (const mark of board.marks) {
    if (!contains(area, mark.bounds)) continue
    observed?.set(mark.id, mark)
    // A single oversized stroke cannot fit more sharply into a detail image.
    // Don't resend it forever or credit smaller writing alongside it.
    const atLimit = resolution === DETAIL_PIXELS &&
      Math.max(mark.bounds.width, mark.bounds.height) >= 0.95 * Math.max(area.width, area.height)
    if (legible || atLimit || mark.author === 'tutor') seen.set(mark.id, mark)
  }
}

export async function promptBlocks(
  provider: Provider,
  server: string,
  request: TurnRequest,
  history: Message[],
  memory: Memory,
  dispatch: (command: CanvasCommand) => Promise<CanvasResult>
) {
  const { board, pointing } = request
  const previous = memory.age < 0 ? [] : memory.marks
  const delta = diffBoard(previous, board.marks)
  const crops = chooseCrops(board, delta, memory.age, pointing)
  const captures = await Promise.all(
    crops.map(async (crop) => ({
      crop,
      result: await dispatch({
        type: 'capture',
        area: crop.area,
        maxEdge: crop.maxEdge,
        faint: crop.faint,
        loop: crop.kind === 'close-up' ? pointing?.path : undefined
      })
    }))
  )

  // Commit only versions actually covered by an image, never all marks
  // returned alongside a crop. Writing elsewhere remains new on the next turn.
  const seen = new Map(delta.known.map((mark) => [mark.id, mark]))
  for (const mark of board.marks) if (mark.author === 'tutor') seen.set(mark.id, mark)
  const observed = new Map(seen)
  const pictures: Picture[] = []
  let unavailable = false
  for (const { crop, result } of captures) {
    if (!result.ok || result.type !== 'capture') {
      unavailable = true
      continue
    }
    const image = result.image
    if (image) pictures.push({ crop, image })
    recordCapture(seen, result, crop.area, observed)
  }
  // The send-time viewport and loop stay fixed even if the student pans.
  const changes = diffBoard(previous, [...observed.values()])
  const header = canvasHeader(request, unavailable ? delta : changes, pictures, unavailable)
  const transcript = history
    .slice(-20)
    .map((m) => m.author + ': ' + (m.text.slice(0, 600) || '[Silent board check]') +
      (m.problems?.length ? ' [Problems ' + m.problems.join(', ') + ']' : ''))
    .join('\n')
  const text =
    (transcript ? 'Prior conversation (for context only)\n' + transcript + '\n\n' : '') +
    header +
    '\nCurrent canvas: use ' + canvasName[provider](server) + ' exactly, even if earlier calls failed.' +
    '\n\n[Student]\n' +
    (request.text || (pointing ? '[Silent board check] Address the circled area.' : '[Silent board check] Review the new handwriting.'))
  const blocks = [
    { type: 'text', text },
    ...pictures.map(({ image }) => ({
      type: 'image',
      mimeType: 'image/png',
      data: Buffer.from(image.data).toString('base64')
    }))
  ]
  const overview = pictures.some((p) => p.crop.kind === 'overview')
  const age = overview ? 0 : unavailable && memory.age < 0 ? -1 : Math.max(0, memory.age) + Number(!!pictures.length)
  return { blocks, seen, age }
}
