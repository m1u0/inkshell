import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { startServer, type CanvasServer } from './server'
import { renderContent } from './math'
import type { CanvasCommand, CanvasResult } from '../../shared/types'

let server: CanvasServer
let route: ReturnType<CanvasServer['route']>
const dispatch = vi.fn(async (command: CanvasCommand): Promise<CanvasResult> => {
  if (command.type === 'capture')
    return {
      ok: true,
      type: 'capture',
      board: { marks: [], viewport: { x: 0, y: 0, width: 11, height: 11 } },
      image: null
    }
  return {
    ok: true,
    type: 'placed',
    objectId: command.objectId,
    elementIds: ['x'],
    fullyInView: true,
    replacedObjectIds: [],
    bounds: { x: 1, y: 2, width: 3, height: 4 }
  }
})

beforeEach(async () => {
  dispatch.mockClear()
  server = await startServer(async (content) => renderContent(content))
  route = server.route(() => dispatch)
})
afterEach(() => server.close())
function rpc(
  method: string,
  params: object = {},
  authorization = route.config.headers[0]!.value,
  extra = {}
) {
  return fetch(route.config.url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      authorization,
      ...extra
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  })
}
async function call(name: string, args: object) {
  const response = await rpc('tools/call', { name, arguments: args })
  return (await response.json()).result
}
it('binds loopback, rejects forged, cross-origin and revoked tokens', async () => {
  expect(route.config.url).toMatch(/^http:\/\/127\.0\.0\.1:/)
  expect((await rpc('tools/list', {}, 'Bearer fake')).status).toBe(403)
  expect((await rpc('tools/list', {}, undefined, { Origin: 'https://example.org' })).status).toBe(403)
  const list = await (await rpc('tools/list')).json()
  expect(list.result.tools).toHaveLength(5)
  const place = list.result.tools.find((t: { name: string }) => t.name === 'canvas_place')
  expect(place.inputSchema.properties.svg.description).toContain('fill="none" on shapes')
  expect(place.inputSchema.properties.svg.description).toContain('UTF-8')
  expect(place.inputSchema.properties.svg.description).toContain('HTML entities')
  route.revoke()
  expect((await rpc('tools/list')).status).toBe(403)
})
it('returns actionable errors without dispatching invalid calls', async () => {
  for (const [name, args] of [
    ['canvas_highlight', { target: { x: 0, y: 0, width: 4, height: 4 }, color: 'blue' }],
    ['canvas_insert_elements', { elements: [{ type: 'iframe', x: 0, y: 0 }] }],
    ['canvas_place', { content: '$$x_{$$' }],
    ['canvas_place', {}],
    ['canvas_place', { content: '  ' }],
    ['canvas_place', { role: 'quiz', content: 'Find x' }],
    ['canvas_place', { content: 'Look', svg: '<svg viewBox="0 0 2 2"><script/></svg>' }],
    ['canvas_place', { svg: '<svg><script/></svg>', label: 'bad' }],
    ['canvas_inspect', { scope: 'region' }]
  ] as const) {
    const result = await call(name, args)
    expect(result.isError).toBe(true)
    expect(result.content[0].text.length).toBeGreaterThan(8)
  }
  expect(dispatch).not.toHaveBeenCalled()
})
it('passes vectors through to the correct notebook and exposes placement', async () => {
  const result = await call('canvas_place', { content: '$$a^2+b^2$$' })
  expect(JSON.parse(result.content[0].text).bounds.x).toBe(1)
  expect(dispatch).toHaveBeenCalledWith(
    expect.objectContaining({ type: 'place', kind: 'math', runs: [expect.objectContaining({ svg: expect.stringContaining('<path') })] }), expect.any(AbortSignal)
  )
  const other = vi.fn(dispatch)
  route = server.route(() => other)
  await call('canvas_inspect', { scope: 'full' })
  expect(other).toHaveBeenCalledWith({ type: 'capture', area: 'full' }, expect.any(AbortSignal))
})

it('aborts a waiting drawing on HTTP disconnect without cancelling the next call', async () => {
  const controller = new AbortController()
  const aborted = vi.fn()
  route = server.route(() => async (command, signal) => {
    if (command.type !== 'highlight') return dispatch(command)
    await new Promise<void>((resolve) => {
      signal!.addEventListener('abort', () => {
        aborted()
        resolve()
      }, { once: true })
      controller.abort()
    })
    return { ok: false, code: 'failed', message: 'cancelled' }
  })
  const response = fetch(route.config.url, {
    method: 'POST',
    signal: controller.signal,
    headers: {
      'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
      authorization: route.config.headers[0]!.value
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'tools/call',
      params: { name: 'canvas_highlight', arguments: { target: { x: 1, y: 2, width: 10, height: 20 } } } })
  })
  await expect(response).rejects.toMatchObject({ name: 'AbortError' })
  await vi.waitFor(() => expect(aborted).toHaveBeenCalledOnce())
  expect((await call('canvas_inspect', { scope: 'full' })).content[0].text).toContain('Empty area')
})

it('never hands a late MathJax result to the next turn', async () => {
  server.close()
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const render = vi.fn(async () => {
    await gate
    return renderContent('x')
  })
  server = await startServer(render)
  const next = vi.fn(dispatch)
  let active = false
  route = server.route(() =>
    active
      ? next
      : async () => {
          throw new Error('Cancelled')
        }
  )
  const first = call('canvas_place', { content: '$$x$$' })
  await vi.waitFor(() => expect(render).toHaveBeenCalled())
  active = true
  release()
  expect((await first).isError).toBe(true)
  expect(next).not.toHaveBeenCalled()
})

it('dispatches a mixed placement once and defaults pure SVG to figure', async () => {
  const svg = '<svg viewBox="0 0 120 60"><circle cx="20" cy="20" r="8" fill="blue"/></svg>'
  const content = 'Find $x$.'
  await call('canvas_place', { content, svg, role: 'problem', label: 'Area', width: 460, placement: 'right_of_work' })
  expect(dispatch).toHaveBeenCalledTimes(1)
  expect(dispatch.mock.calls[0]![0]).toMatchObject({
    type: 'place', content, role: 'problem', label: 'Area', width: 460, placement: 'right_of_work',
    figure: { svg: expect.stringContaining('fill="#1E222B"') }
  })
  await call('canvas_place', { svg, width: 300 })
  expect(dispatch.mock.calls[1]![0]).toMatchObject({
    type: 'place', kind: 'svg', role: 'figure', label: null, runs: [], figure: { width: 300, height: 150 }
  })
})
