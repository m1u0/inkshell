import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { join } from 'node:path'
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import * as settings from './settings'
import { Sessions, titleFrom } from './sessions'
import type { Message, SaveNotebook } from '../../shared/types'

let root: string
let store: Sessions
let id: string
const trash = vi.fn(async (_path: string) => {})
const path = (file: string) => join(root, 'sessions', id, file)
const message = (): Message => ({
  id: randomUUID(),
  text: 'what is a resistor?',
  author: 'student',
  createdAt: Date.now()
})
const save = (x: number): SaveNotebook => ({
  notebookId: id,
  scroll: { x, y: 10 },
  preview: null,
  scene: JSON.stringify({
    type: 'excalidraw',
    version: 2,
    source: 'test',
    elements: [{ x }],
    appState: {},
    files: {}
  })
})

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'inkshell-'))
  trash.mockClear()
  store = new Sessions(root, trash)
  await store.init()
  id = store.current
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

it('keeps saves atomic and ordered while rename and retry race with autosave', async () => {
  const words = message()
  const writing = Promise.all([
    store.append(id, words),
    store.save(save(1)),
    store.rename({ notebookId: id, title: 'Manual' }),
    store.append(id, words),
    store.save(save(2))
  ])
  for (let i = 0; i < 12; i++) JSON.parse(await readFile(path('scene.excalidraw'), 'utf8'))
  await writing
  const book = await store.open()
  expect(book.title).toBe('Manual')
  expect(book.messages).toEqual([words])
  expect(book.scroll.x).toBe(2)
  expect(book.scene).toBe(save(2).scene)
  expect((await readdir(path(''))).filter((file) => file.endsWith('.tmp'))).toEqual([])
})
it('uses a short first sentence until renamed', async () => {
  expect(titleFrom('why is the force acting in this direction?')).toBe('Why is the force acting in')
  expect(titleFrom('capacitors! hello world')).toBe('Capacitors')
  expect((await store.open()).named).toBe(false)
  await store.append(id, message())
  await store.append(id, { ...message(), text: 'new topic' })
  expect(store.list()[0]?.title).toBe('What is a resistor')
})
it('survives corrupt files and ignores interrupted writes', async () => {
  const good = await store.create()
  await store.save(save(4))
  await writeFile(path('meta.json'), '{')
  await writeFile(path('messages.json'), 'oops')
  await writeFile(path('scene.excalidraw.tmp'), 'bad')
  store = new Sessions(root, trash)
  await store.init()
  expect((await store.open()).id).toBe(good.id)
  expect((await store.open(id)).scene).toBe(save(4).scene)
  await writeFile(path('scene.excalidraw'), '[')
  expect((await store.open(id)).scene).toBeNull()
})
it('clears what a crash left of unfinished writes, and nothing else', async () => {
  await store.save(save(1))
  const unfinished = [path(`scene.excalidraw.${randomUUID()}.tmp`), path(`meta.json.${randomUUID()}.tmp`), join(root, `settings.json.${randomUUID()}.tmp`)]
  // Not named by the app, or beside no whole file that it could have been meant for.
  const kept = [path('scene.excalidraw.tmp'), path('scene.excalidraw.mine.tmp'), path(`notes.${randomUUID()}.tmp`), path(`seen.json.${randomUUID()}.tmp`), path('scene.damaged-1.excalidraw')]
  for (const file of [...unfinished, ...kept]) await writeFile(file, 'half')
  store = new Sessions(root, trash)
  await store.init()
  for (const file of unfinished) await expect(readFile(file)).rejects.toThrow('ENOENT')
  for (const file of kept) expect(await readFile(file, 'utf8')).toBe('half')
  expect((await store.open(id)).scene).toBe(save(1).scene)
})
it.each(['scene.excalidraw', 'messages.json', 'meta.json'])('leaves no half notebook behind when its %s cannot be written', async (file) => {
  const write = settings.atomicWrite
  const full = vi.spyOn(settings, 'atomicWrite').mockImplementation(async (path, data) => {
    if (path.endsWith(file)) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' })
    return write(path, data)
  })
  await expect(store.create()).rejects.toThrow('disk full')
  full.mockRestore()
  expect(await readdir(join(root, 'sessions'))).toEqual([id])
  store = new Sessions(root, trash)
  await store.init()
  expect(store.list().map((book) => book.id)).toEqual([id])
})
it('restores a removed book and trashes leftovers after a restart', async () => {
  await store.remove(id)
  expect(store.list()).toHaveLength(1)
  expect(store.current).not.toBe(id)
  expect((await store.restore(id)).id).toBe(id)
  await store.remove(id)
  expect(trash).not.toHaveBeenCalled()
  await new Sessions(root, trash).init()
  // From where the Finder can put it back.
  expect(trash).toHaveBeenCalledWith(path(''))
})
it('gives up a conversation only once its notebook is in the Trash or has another', async () => {
  await store.setSession(id, 'first', 'claude')
  await store.setSession(id, 'first', 'claude')
  expect(store.abandoned('claude')).toEqual([])
  await store.setSession(id, 'other', 'antigravity')
  expect(store.abandoned('claude')).toEqual(['first'])
  await store.setSession(id, 'last', 'claude')
  await store.remove(id)
  expect(store.abandoned('claude')).toEqual(['first'])
  await store.restore(id)
  await store.remove(id)
  trash.mockRejectedValueOnce(new Error('no Trash here'))
  await store.emptyTrash()
  expect(await readdir(join(root, 'removed'))).toEqual([id])
  trash.mockImplementationOnce((path) => rm(path, { recursive: true }))
  await store.emptyTrash()
  store = new Sessions(root, (path) => rm(path, { recursive: true }))
  await store.init()
  expect(store.abandoned('claude')).toEqual(expect.arrayContaining(['first', 'last']))
  // Put back by hand, or copied: a notebook has it again.
  await store.setSession(store.current, 'last', 'claude')
  expect(store.abandoned('claude')).toEqual(['first'])
  await store.forget('claude', ['first'])
  expect(store.abandoned('claude')).toEqual([])
})
it('gives up nothing while a notebook cannot be read', async () => {
  await store.setSession(id, 'first', 'claude')
  await store.setSession(id, 'last', 'claude')
  await chmod(path('meta.json'), 0)
  store = new Sessions(root, trash)
  await store.init()
  expect(store.inUse).toBeUndefined()
  expect(store.abandoned('claude')).toEqual([])
  await chmod(path('meta.json'), 0o600)
  store = new Sessions(root, trash)
  await store.init()
  expect(store.inUse).toEqual(new Set(['last']))
  expect(store.abandoned('claude')).toEqual(['first'])
})
it('rejects escapes and unknown ids without creating paths', async () => {
  for (const invalid of ['../settings.json', '/tmp', id + '/..', randomUUID()]) {
    await expect(store.open(invalid)).rejects.toThrow()
    await expect(store.remove(invalid)).rejects.toThrow()
    await expect(store.restore(invalid)).rejects.toThrow()
    await expect(store.save({ ...save(0), notebookId: invalid })).rejects.toThrow()
  }
})
it('persists observation versions with their session across a restart', async () => {
  await store.setSession(id, 'saved-session', 'claude')
  const memory = { sessionId: 'saved-session', marks: [], age: 4, usage: 900 }
  await store.append(id, { ...message(), author: 'tutor' }, memory)
  store = new Sessions(root, trash)
  await store.init()
  expect(store.lastSession('claude').id).toBe('saved-session')
  // Nobody else can resume it.
  expect(store.lastSession('antigravity').id).toBeNull()
  expect((await store.append(id, message())).memory).toEqual(memory)
})
it('has a default for each tutor and saves only what the student picks', async () => {
  expect(store.lastSession('antigravity')).toMatchObject({ model: 'gemini-4-neon', effort: 'medium' })
  expect(store.lastSession('claude')).toMatchObject({ model: 'claude-opus-5-6', effort: 'medium' })
  await store.settings.choose('antigravity', { effort: 'high' })
  await store.settings.choose('claude', { model: 'sonnet' })
  const reopened = new Sessions(root, trash)
  await reopened.init()
  expect(reopened.lastSession('antigravity')).toMatchObject({ model: 'gemini-4-neon', effort: 'high' })
  expect(reopened.lastSession('claude')).toMatchObject({ model: 'sonnet', effort: 'medium' })
  expect(JSON.parse(await readFile(join(root, 'settings.json'), 'utf8'))).toMatchObject({
    antigravity: { effort: 'high' },
    claude: { model: 'sonnet' }
  })
})
it.each([
  [{ model: 'gemini-4-neon', effort: 'low' }, {}, {}],
  [{ model: 'gemini-4-neon', effort: 'low', claude: { model: 'default', effort: 'low' } }, {}, {}],
  [{ model: 'gemini-4-carbon', effort: 'low', claude: { model: 'opus', effort: 'high' } }, { model: 'gemini-4-carbon' }, { model: 'opus', effort: 'high' }],
  [{ effort: 'high', claude: null }, { effort: 'high' }, {}],
  // Picked in this version, where low is no longer the default.
  [{ antigravity: { effort: 'low' }, claude: { effort: 'low' } }, { effort: 'low' }, { effort: 'low' }]
])('keeps the picks but not the defaults saved in %j', async (saved, antigravity, claude) => {
  await writeFile(join(root, 'settings.json'), JSON.stringify({ mode: 'partner', ...saved }))
  await store.settings.load()
  expect(store.settings.value).toMatchObject({ mode: 'partner' })
  expect(store.settings.value.antigravity).toEqual(antigravity)
  expect(store.settings.value.claude).toEqual(claude)
  expect(store.settings.choice('antigravity')).toEqual({ model: 'gemini-4-neon', effort: 'medium', ...antigravity })
})

it('validates the scene and saves the exact original text, including whitespace and unknown fields', async () => {
  const scene = JSON.stringify({ ...JSON.parse(save(5).scene), extra: 'α' }, null, 2) + '\n'
  await store.save({ ...save(5), scene })
  expect(await readFile(path('scene.excalidraw'), 'utf8')).toBe(scene)
  expect((await store.open()).scene).toBe(scene)
  for (const invalid of ['{', '{}', JSON.stringify({ ...JSON.parse(scene), elements: [null] })])
    await expect(store.save({ ...save(6), scene: invalid })).rejects.toThrow()
  expect(await store.drawing(id)).toBe(scene)
})

it('preserves damaged scenes byte for byte before a save and notifies once per incident', async () => {
  const recovered = vi.fn()
  store.onRecovered = recovered
  const damaged = Buffer.from([0xff, 0x7b])
  await writeFile(path('scene.excalidraw'), damaged)
  expect((await store.open()).scene).toBeNull()
  await store.open()
  await store.save(save(1))
  const first = recovered.mock.calls[0]![0]
  expect(first).toMatch(/scene\.damaged-.*\.excalidraw$/)
  expect(await readFile(first)).toEqual(damaged)
  const reopened = new Sessions(root, trash)
  reopened.onRecovered = recovered
  await reopened.init()
  await reopened.open()
  expect(recovered).toHaveBeenCalledTimes(1)
  const invalid = JSON.stringify({ ...JSON.parse(save(4).scene), files: { file: null } })
  await writeFile(path('scene.excalidraw'), invalid)
  await reopened.open()
  const second = recovered.mock.calls[1]![0]
  expect(await readFile(second, 'utf8')).toEqual(invalid)
  expect(await readFile(first)).toEqual(damaged)
})
it('backs up partially invalid metadata and messages before keeping the valid fields and messages', async () => {
  const words = message()
  const meta = JSON.stringify({
    ...JSON.parse(await readFile(path('meta.json'), 'utf8')),
    title: 'Circuits',
    scroll: false
  })
  const messages = JSON.stringify([words, { author: 'unknown' }])
  await writeFile(path('meta.json'), meta)
  await writeFile(path('messages.json'), messages)
  store = new Sessions(root, trash)
  const recovered = vi.fn()
  store.onRecovered = recovered
  await store.init()
  expect(await store.open()).toMatchObject({ title: 'Circuits', messages: [words] })
  await store.rename({ notebookId: id, title: 'Renamed' })
  await store.append(id, message())
  await store.open()
  expect(recovered).toHaveBeenCalledTimes(2)
  expect(await readFile(recovered.mock.calls[0]![0], 'utf8')).toBe(meta)
  expect(await readFile(recovered.mock.calls[1]![0], 'utf8')).toBe(messages)
})
it('surfaces a failed write at drain and allows a successful retry', async () => {
  await expect(store.save({ ...save(5), scene: '{}' })).rejects.toThrow()
  await store.rename({ notebookId: id, title: 'Unrelated change' })
  await expect(store.drain()).rejects.toThrow()
  await store.save(save(5))
  await expect(store.drain()).resolves.toBeUndefined()
})
it('does not hide a failed settings write at shutdown', async () => {
  const settings = join(root, 'settings.json')
  await rm(settings)
  await mkdir(settings)
  await expect(store.settings.update({ mode: 'partner' })).rejects.toThrow()
  await expect(store.drain()).rejects.toThrow()
  await rm(settings, { recursive: true })
  await store.settings.update({ mode: 'partner' })
  await store.drain()
})
it('does not block a later quit after the user chose Close Without Saving', async () => {
  await expect(store.save({ ...save(5), scene: '{}' })).rejects.toThrow()
  store.discardFailedSave(id)
  await store.drain()
  expect((await store.open()).scene).toBeNull()
})

it.each([
  [{}, 'system', 'dot'],
  [{ theme: 'sepia', cursor: 'crosshair' }, 'system', 'crosshair'],
  [{ theme: 'dark', cursor: 'brush', card: {} }, 'dark', 'dot']
])('loads appearance preferences independently from %j', async (appearance, theme, cursor) => {
  const legacy = {
    last: id,
    mode: 'partner',
    antigravity: { model: 'custom', effort: 'high' },
    claude: { model: 'opus', effort: 'medium' },
    bounds: { x: 20, y: 30, width: 900, height: 600 }
  }
  await writeFile(join(root, 'settings.json'), JSON.stringify({ ...legacy, ...appearance }))
  await store.settings.load()
  expect(store.settings.value).toEqual({ ...legacy, theme, cursor, card: null })
  const card = { side: 'left', x: 20, y: null } as const
  await store.settings.update({ theme: 'light', cursor: 'crosshair', card })
  const reopened = new Sessions(root, trash)
  await reopened.init()
  expect(reopened.settings.value).toEqual({ ...legacy, theme: 'light', cursor: 'crosshair', card })
})
