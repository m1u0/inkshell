import { expect, it, vi } from 'vitest'
import type { BoardMark, CanvasCommand, TurnRequest } from '../../shared/types'
import { chooseCrops, contains, diffBoard, writingGroups } from './vision'
import { promptBlocks, selectedInk, type Memory } from './context'

const server = 'inkshell-canvas-2'
const viewport = { x: -100, y: -20, width: 1200, height: 800 }
const mark = (id: string, x: number, y: number, changedAt = 1): BoardMark => ({
  id,
  version: 1,
  author: 'student',
  kind: 'ink',
  bounds: { x, y, width: 18, height: 14 },
  changedAt,
  color: 'ink',
  objectId: null,
  label: null
})
const old = [mark('a', 100, 100), mark('b', 152, 99), mark('c', 225, 105), mark('d', 600, 600)]
const request: TurnRequest = {
  turnId: 'turn',
  notebookId: 'book',
  text: 'why?',
  board: { viewport, marks: old },
  pointing: null
}
const memory: Memory = { sessionId: 'session', marks: old, age: 2 }
it('orders work by time, joins small strokes, and separates pauses and lines', () => {
  const groups = writingGroups([
    mark('a', 10, 0, 100),
    mark('b', 10, 110, 2),
    mark('c', 50, 2, 110),
    mark('d', 50, 2, 20000)
  ])
  expect(groups.map((g) => g.y)).toEqual([110, 0, 2])
  expect(groups[1]?.width).toBe(58)
})
it('isolates changed, added, moved and erased marks, including tutor undo', () => {
  const tutor: BoardMark = { ...old[0]!, author: 'tutor', kind: 'math', objectId: 'obj', id: 't' }
  const changes = diffBoard(
    [...old, tutor],
    [
      { ...mark('b', 500, 400), version: 2, bounds: { x: 500, y: 400, width: 40, height: 30 } },
      mark('new', 33, 33)
    ]
  )
  expect(changes.changed.map((m) => m.id)).toEqual(['b'])
  expect(changes.erased).toHaveLength(4)
  expect(changes.added.map((m) => m.id)).toEqual(['new'])
  expect(changes.removedTutor).toEqual([tutor])
})
it('expands a tiny edit to the whole line, fades old work and periodically refreshes', () => {
  const board = { viewport, marks: [...old, mark('minus', 190, 103)] }
  const changes = diffBoard(old, board.marks)
  const [crop] = chooseCrops(board, changes, 2, null)
  expect(crop?.kind).toBe('work')
  expect(crop?.faint).toEqual(['a', 'b', 'c'])
  expect(contains(crop!.area, old[0]!.bounds)).toBe(true)
  expect(contains(crop!.area, old[2]!.bounds)).toBe(true)
  expect(chooseCrops(board, changes, 7, null)[0]?.kind).toBe('overview')
  expect(chooseCrops(board, diffBoard([], board.marks), 0, null)[0]?.kind).toBe('overview')
})
it('sends no image for unchanged work, except a pointed close-up', async () => {
  const dispatch = vi.fn()
  const { blocks } = await promptBlocks('antigravity', server, request, [], memory, dispatch)
  expect(dispatch).not.toHaveBeenCalled()
  expect(blocks).toHaveLength(1)
  const pointing = {
    bounds: old[1]!.bounds,
    path: [
      [1, 1],
      [2, 2],
      [3, 3]
    ] as [number, number][]
  }
  dispatch.mockResolvedValue({
    ok: true,
    type: 'capture',
    board: request.board,
    image: { area: pointing.bounds, width: 36, height: 28, data: new Uint8Array([42]) }
  })
  const pointed = await promptBlocks('antigravity', server, { ...request, pointing }, [], memory, dispatch)
  expect(pointed.blocks[0]).toMatchObject({
    text: expect.stringContaining('Image 1 close-up [152,99,18,14] 36x28 px. x=152+u*18/36 y=99+v*14/28')
  })
  expect(pointed.blocks[1]).toMatchObject({ data: 'Kg==' })
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ loop: pointing.path }))
})
it('uses captured versions and never credits ink outside the crop or a failed capture', async () => {
  const board = { viewport, marks: [...old, mark('minus', 190, 103)] }
  const actual = {
    viewport,
    marks: [...old, { ...mark('minus', 190, 103), version: 2 }, mark('late', 1050, 300)]
  }
  const result = await promptBlocks('antigravity', server, { ...request, board }, [], memory, async (command) => {
    if (command.type !== 'capture' || typeof command.area === 'string') throw Error()
    return {
      ok: true,
      type: 'capture',
      board: actual,
      image: { area: command.area, width: 400, height: 200, data: new Uint8Array() }
    }
  })
  expect(result.seen.get('minus')?.version).toBe(2)
  expect(result.seen.has('late')).toBe(false)
  const failed = await promptBlocks('antigravity', server, { ...request, board }, [], memory, async () => ({
    ok: false,
    code: 'notebook-closed',
    message: 'closed'
  }))
  expect(failed.seen.has('minus')).toBe(false)
  expect(failed.blocks[0]).toMatchObject({ text: expect.stringContaining('Capture unavailable') })
})
it('keeps the circled image last and supplies the exact mapping for each image', async () => {
  const pointing = {
    bounds: old[0]!.bounds,
    path: [
      [100, 100],
      [103, 110],
      [100, 100]
    ] as [number, number][]
  }
  const { blocks } = await promptBlocks(
    'antigravity',
    server,
    { ...request, pointing },
    [],
    { ...memory, marks: [] },
    async (command) => {
      if (command.type !== 'capture' || typeof command.area === 'string') throw Error()
      return {
        ok: true,
        type: 'capture',
        board: request.board,
        image: { area: command.area, width: 800, height: 600, data: new Uint8Array([command.loop ? 2 : 1]) }
      }
    }
  )
  expect(blocks).toHaveLength(3)
  expect(blocks[0]).toMatchObject({ text: expect.stringContaining('Image 1 overview') })
  expect(blocks[0]).toMatchObject({
    text: expect.stringContaining(
      'Image 2 close-up [52,52,114,110] 800x600 px. x=52+u*114/800 y=52+v*110/600'
    )
  })
  expect(blocks[2]).toMatchObject({ data: 'Ag==' })
})
it('records an erasure during capture and leaves the original memory intact until success', async () => {
  const board = { viewport, marks: [...old, mark('minus', 190, 103)] }
  const result = await promptBlocks('antigravity', server, { ...request, board }, [], memory, async (command) => {
    if (command.type !== 'capture' || typeof command.area === 'string') throw Error()
    return {
      ok: true,
      type: 'capture',
      board: { viewport, marks: board.marks.slice(1) },
      image: { area: command.area, width: 400, height: 200, data: new Uint8Array() }
    }
  })
  expect(result.seen.has('a')).toBe(false)
  expect(result.blocks[0]).toMatchObject({ text: expect.stringContaining('Erased [100,100,18,14]') })
  expect(memory.marks[0]?.id).toBe('a')
})
it('describes a dragged group once and captures only a meaningful new juxtaposition', async () => {
  const original = [mark('a', 10, 10), mark('b', 30, 10), mark('c', 800, 300)]
  const drag = (x: number, y: number) => ({
    viewport,
    marks: [{ ...mark('a', x, y), version: 2 }, { ...mark('b', x + 20, y), version: 2 }, original[2]!]
  })
  const dispatch = vi.fn()
  const moved = await promptBlocks(
    'antigravity',
    server,
    { ...request, board: drag(410, 120) },
    [],
    { ...memory, marks: original },
    dispatch
  )
  expect(dispatch).not.toHaveBeenCalled()
  expect(moved.blocks[0]).toMatchObject({
    text: expect.stringContaining('Moved ink [10,10,38,14] to [410,120,38,14]')
  })
  expect(moved.seen.get('b')?.version).toBe(2)
  const beside = drag(745, 300)
  const changes = diffBoard(original, beside.marks)
  expect(chooseCrops(beside, changes, 1, null)).toHaveLength(1)
})
it('reports the new bounds of a tutor drawing after a drag', async () => {
  const circuit: BoardMark = {
    ...mark('t', 130, 160),
    objectId: 'circuit',
    author: 'tutor',
    kind: 'svg',
    label: 'RC'
  }
  const moved = { ...circuit, bounds: { ...circuit.bounds, x: 450 }, version: 2 }
  const { blocks } = await promptBlocks(
    'antigravity',
    server,
    { ...request, board: { viewport, marks: [moved] } },
    [],
    { ...memory, marks: [circuit] },
    vi.fn()
  )
  expect(blocks).toHaveLength(1)
  expect(blocks[0]).toMatchObject({ text: expect.stringContaining('Tutor svg circuit "RC" [450,160,18,14]') })
})

it('keeps the last edited line sharp and revisits only the detail missing from a wide overview', async () => {
  const marks = [mark('a', 0, 0, 1), mark('b', 2000, 0, 2), mark('c', 4000, 0, 3),
    mark('d', 6000, 0, 4), mark('last', 35, 0, 5)]
  const board = { viewport, marks }
  const capture = vi.fn(async (command: CanvasCommand) => {
    if (command.type !== 'capture' || typeof command.area === 'string') throw Error()
    const area = command.area
    const scale = Math.min(2, command.maxEdge! / area.width)
    return {
      ok: true as const, type: 'capture' as const, board,
      image: { area, width: Math.round(area.width * scale), height: Math.round(area.height * scale), data: new Uint8Array() }
    }
  })
  const first = await promptBlocks('antigravity', server, { ...request, board }, [], { ...memory, marks: [] }, capture)
  expect(first.blocks).toHaveLength(5)
  expect(first.blocks[0]).toMatchObject({ text: expect.stringContaining('New [2000,0,18,14]') })
  expect([...first.seen.keys()].sort()).toEqual(['a', 'c', 'd', 'last'])
  const next = await promptBlocks('antigravity', server, { ...request, board }, [], { ...memory, marks: [...first.seen.values()] }, capture)
  expect(next.seen.size).toBe(5)
  expect(next.blocks[0]).toMatchObject({ text: expect.stringContaining('New [2000,0,18,14]') })
  const final = await promptBlocks('antigravity', server, { ...request, board }, [], { ...memory, marks: [...next.seen.values()] }, capture)
  expect(final.blocks).toHaveLength(1)
})

it('shows the whole nearby diagram, snaps outward and keeps distant content out of the detail', () => {
  const circuit: BoardMark = { ...mark('circuit', 0, 0), author: 'tutor', kind: 'elements', objectId: 'circuit',
    bounds: { x: -20.25, y: 10.4, width: 300, height: 280 } }
  const terminal = { ...circuit, id: 'part', bounds: { x: 270, y: 390, width: 30, height: 40 } }
  const label = mark('voltage', 60.03, 54.78)
  const previous = [circuit, terminal, mark('far', 8000, 100)]
  const board = { viewport, marks: [...previous, label] }
  const [work] = chooseCrops(board, diffBoard(previous, board.marks), 1, null)
  expect(work?.kind).toBe('work')
  expect(work?.area).toEqual({ x: -57, y: -30, width: 393, height: 500 })
  const tall = { ...circuit, author: 'student' as const, objectId: null }
  const ink = { viewport, marks: [...old, tall, label] }
  const [crop] = chooseCrops(ink, diffBoard([...old, tall], ink.marks), 1, null)
  expect(contains(crop!.area, tall.bounds)).toBe(true)
})

it('recognizes a same-version lasso drop and leaves it at full opacity on an overview', () => {
  const dragged = mark('a', 400, 300)
  const board = { viewport, marks: [dragged, ...old.slice(1), mark('new', 420, 300)] }
  const delta = diffBoard(old, board.marks)
  expect(delta.moved).toEqual([{ from: old[0]!.bounds, to: dragged.bounds, objectId: null }])
  expect(chooseCrops(board, delta, 7, null)[0]).toMatchObject({ kind: 'overview', faint: ['b', 'c', 'd'] })
})

it('reconciles an empty successful capture without claiming capture failed', async () => {
  const board = { viewport, marks: [...old, mark('gone', 190, 103)] }
  const result = await promptBlocks('antigravity', server, { ...request, board }, [], memory, async () => ({
    ok: true, type: 'capture', board: { viewport, marks: old.slice(-1) }, image: null
  }))
  expect([...result.seen.keys()]).toEqual(['d'])
  expect(result.blocks).toHaveLength(1)
  expect(result.blocks[0]).toMatchObject({ text: expect.stringContaining('Erased') })
  expect(result.blocks[0]).toMatchObject({ text: expect.not.stringMatching(/unavailable|New /) })
})

it('keeps refreshing after a missed overview even when new work is close to already seen ink', () => {
  const board = { viewport, marks: [...old, mark('dot', 160, 108)] }
  expect(chooseCrops(board, diffBoard(old, board.marks), -1, null)[0]?.kind).toBe('overview')
})

it('does not retry a single long stroke forever or mark the adjacent fine ink seen', async () => {
  const long = { ...mark('long', 0, 0, 2), bounds: { x: 0, y: 0, width: 5000, height: 10 } }
  const marks = [mark('fine', 0, 0), mark('b', 0, 1500), mark('c', 0, 3000), long]
  const board = { viewport, marks }
  const result = await promptBlocks('antigravity', server, { ...request, board }, [], { ...memory, marks: [] }, async (command) => {
    if (command.type !== 'capture' || typeof command.area === 'string') throw Error()
    const area = command.area
    const scale = Math.min(2, command.maxEdge! / Math.max(area.width, area.height))
    return { ok: true, type: 'capture', board,
      image: { area, width: Math.round(area.width * scale), height: Math.round(area.height * scale), data: new Uint8Array() } }
  })
  expect(result.seen.has('long')).toBe(true)
  expect(result.seen.has('fine')).toBe(false)
})

it('pins one live problem verbatim across recovery, even when it is offscreen or older than the transcript', async () => {
  const content = 'A'.repeat(650) + '\n$R = 4\\,\\mathrm{k}\\Omega$'
  const problem: BoardMark = { ...mark('first', 100, 9000), author: 'tutor', role: 'problem', kind: 'content', objectId: 'p1', content }
  const other: BoardMark = { ...problem, id: 'second', objectId: 'p2', content: 'Later exercise' }
  const note: BoardMark = { ...other, id: 'note', objectId: 'n', role: 'note', content: 'Reference sheet' }
  const history = Array.from({ length: 25 }, (_, i) => ({ author: 'student' as const, text: '', id: String(i), createdAt: i }))
  const send = async (marks: BoardMark[]) => {
    const board = { viewport, activeProblemId: 'p1', marks }
    const { blocks } = await promptBlocks('antigravity', server, { ...request, board }, history, { ...memory, age: -1 },
      async () => ({ ok: false, code: 'notebook-closed', message: 'closed' }))
    if (!blocks[0] || !('text' in blocks[0])) throw Error('Missing canvas header')
    return blocks[0].text
  }
  const restored = await send([problem, other, note])
  expect(restored).toContain(JSON.stringify(content))
  expect(restored).not.toContain('Later exercise')
  expect(restored).not.toContain('Reference sheet')
  expect(restored).toContain('[Silent board check]')
  expect(await send([other, note])).toContain('Later exercise')
  expect(await send([note])).not.toContain('Active problem')
})

it('a silent lasso check points without granting erase permission and frames the circle neutrally', async () => {
  const pointing: TurnRequest['pointing'] = {
    bounds: old[0]!.bounds, selection: ['a'], path: [[1, 1], [40, 50], [2, 1]]
  }
  expect(selectedInk({ ...request, pointing, text: '' })).toEqual([])
  expect(selectedInk({ ...request, pointing, text: 'Erase selection' })).toEqual([old[0]])
  const pointed = await promptBlocks('antigravity', server, { ...request, pointing, text: '' }, [], memory, async () => ({
    ok: true, type: 'capture', board: request.board, image: { area: pointing.bounds, width: 36, height: 28, data: new Uint8Array([1]) }
  }))
  expect(pointed.blocks[0]).toMatchObject({ text: expect.stringContaining('[Student]\n[Silent board check] Address the circled area.') })
  const unpointed = await promptBlocks('antigravity', server, { ...request, pointing: null, text: '' }, [], memory, vi.fn())
  expect(unpointed.blocks[0]).toMatchObject({ text: expect.stringContaining('[Student]\n[Silent board check] Review the new handwriting.') })
})
