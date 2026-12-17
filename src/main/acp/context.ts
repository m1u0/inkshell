/**
 * ACP prompt format. Optional prior transcript, then a single text block like
 * the example below, then PNG blocks in numbered order. All board rectangles
 * are [left,top,width,height] in board units, y down. Right and bottom are
 * exclusive. Image pixels (u,v) start at the top left. Each image supplies
 * its own exact mapping. Omit absent lines. New and Changed list student
 * regions in writing order. Moved reports a drag from the old rect to the new rect.
 * Tutor objects use one line per logical object (kind, id, optional quoted
 * label, bounds); Removed tutor lists ones that disappeared. No stroke IDs.
 * Images are overview, work, or close-up. In work images only, previously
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
  Rect,
  TurnRequest
} from '../../shared/types'
import { chooseCrops, contains, diffBoard, objects, writingGroups, type Changes, type Crop } from './vision'

export type TutorMode = 'socratic' | 'partner'
export type CanvasToolName =
  | 'canvas_inspect'
  | 'canvas_insert_math'
  | 'canvas_insert_svg'
  | 'canvas_insert_elements'
  | 'canvas_highlight'
  | 'canvas_remove'

export const memorySchema = z.object({
  sessionId: z.string(),
  marks: z.array(boardMarkSchema),
  age: z.int().nonnegative(),
  usage: z.number().optional()
})
export type Memory = z.infer<typeof memorySchema>

interface Picture {
  image: Png
  crop: Crop
}

const rect = ({ x, y, width, height }: Rect) => JSON.stringify([x, y, width, height])

export function describeImage({ area, width, height }: Png) {
  return (
    rect(area) +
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

function tutorObject(mark: BoardMark) {
  return [mark.kind, mark.objectId, mark.label && JSON.stringify(mark.label), rect(mark.bounds)]
    .filter(Boolean)
    .join(' ')
}

export function layoutHeader(board: BoardState) {
  return [
    'Viewport ' + rect(board.viewport),
    ...[...objects(board.marks).values()].map((mark) => 'Tutor ' + tutorObject(mark))
  ]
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
    lines.push(request.board.marks.length ? 'No new student work.' : 'Empty board.')
  for (const mark of changes.tutor.values()) lines.push('Tutor ' + tutorObject(mark))
  if (request.pointing) lines.push('Circled ' + rect(request.pointing.bounds))
  if (unavailable) lines.push('Capture unavailable for part or all of the board.')
  pictures.forEach(({ image, crop }, i) => {
    const faded = crop.faint?.length ? ' (older ink faded)' : ''
    lines.push('Image ' + (i + 1) + ' ' + crop.kind + faded + ' ' + describeImage(image))
  })
  return lines.join('\n')
}

// Reconcile the pixels with the state captured at the same instant. A mark
// may have disappeared or moved while the request crossed the IPC boundary.
export function recordCapture(seen: Map<string, BoardMark>, board: BoardState, area: Rect) {
  const ids = new Set(board.marks.map((mark) => mark.id))
  for (const [id, mark] of seen) {
    if (!ids.has(id) && contains(area, mark.bounds)) seen.delete(id)
  }
  for (const mark of board.marks) {
    if (contains(area, mark.bounds)) seen.set(mark.id, mark)
  }
}

export async function promptBlocks(
  server: string,
  request: TurnRequest,
  history: Message[],
  memory: Memory,
  dispatch: (command: CanvasCommand) => Promise<CanvasResult>
) {
  const { board, pointing } = request
  const delta = diffBoard(memory.marks, board.marks)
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
  const pictures: Picture[] = []
  let unavailable = false
  for (const { crop, result } of captures) {
    if (!result.ok || result.type !== 'capture' || !result.image) {
      unavailable = true
      continue
    }
    const image = result.image
    pictures.push({ crop, image })
    recordCapture(seen, result.board, image.area)
  }
  // The send-time viewport and loop stay fixed even if the student pans.
  const observed = diffBoard(memory.marks, [...seen.values()])
  const header = canvasHeader(request, unavailable ? delta : observed, pictures, unavailable)
  const transcript = history
    .slice(-20)
    .map((m) => m.author + ': ' + m.text.slice(0, 600))
    .join('\n')
  const text =
    (transcript ? 'Prior conversation (for context only)\n' + transcript + '\n\n' : '') +
    header +
    `\nCurrent canvas: use ServerName="${server}" exactly, even if earlier calls failed.` +
    '\n\n[Student]\n' +
    request.text
  const blocks = [
    { type: 'text', text },
    ...pictures.map(({ image }) => ({
      type: 'image',
      mimeType: 'image/png',
      data: Buffer.from(image.data).toString('base64')
    }))
  ]
  const overview = pictures.some((p) => p.crop.kind === 'overview')
  return { blocks, seen, age: overview ? 0 : Math.max(0, memory.age) + Number(!!pictures.length) }
}
