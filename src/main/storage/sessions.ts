import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join, parse } from 'node:path'
import { z } from 'zod'
import { notebookIdSchema, previewSchema, providerSchema, sceneSchema, scrollSchema } from '../../shared/schemas'
import type { Message, Notebook, NotebookSummary, Provider, RenameNotebook, SaveNotebook } from '../../shared/types'
import { memorySchema, seenInk, type Memory } from '../acp/context'
import { Settings, atomicWrite, clearUnfinished, readJson } from './settings'

const metaSchema = z.object({
  id: notebookIdSchema,
  title: z.string().min(1),
  named: z.boolean(),
  createdAt: z.number(),
  updatedAt: z.number(),
  preview: previewSchema.nullable().default(null),
  acpSessionId: z.string().nullable().default(null),
  /** Whose session that is. No other provider can resume it. */
  provider: providerSchema.default('antigravity'),
  scroll: scrollSchema.default({ x: 0, y: 0 })
})
type Meta = z.infer<typeof metaSchema>
const messageSchema = z.object({
  id: z.string(),
  author: z.enum(['student', 'tutor']),
  text: z.string(),
  problems: z.array(z.string()).optional(),
  createdAt: z.number()
})
const notebookFiles = ['meta.json', 'scene.excalidraw', 'messages.json', 'seen.json']
const emptyScene = JSON.stringify({
  type: 'excalidraw',
  version: 2,
  source: 'Inkshell',
  elements: [],
  appState: {},
  files: {}
})

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

async function readDocument(path: string) {
  let bytes: Buffer
  try {
    bytes = await readFile(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return { bytes, text, value: JSON.parse(text) as unknown }
  } catch {
    return { bytes, text: '', value: null }
  }
}

function summary({ id, title, named, createdAt, updatedAt, preview }: Meta): NotebookSummary {
  return { id, title, named, createdAt, updatedAt, preview }
}

export function titleFrom(text: string) {
  const sentence = text.trim().split(/(?:[.?!。！？]+(?=\s|$)|\n)/u)[0]!
  const title = sentence
    .split(/\s+/)
    .slice(0, 6)
    .join(' ')
    .slice(0, 200)
    .replace(/[\p{P}\s]+$/u, '')
  return title.replace(/\p{L}/u, (letter) => letter.toUpperCase())
}

export class Sessions {
  readonly settings: Settings
  private readonly root: string
  private readonly removed: string
  private readonly books = new Map<string, Meta>()
  private readonly recoverable = new Set<string>()
  private tail = Promise.resolve()
  private inspected = new Set<string>()
  /** A notebook could not be read, so it is not among the books. */
  private isPartial = false
  private unsaved = new Map<string, unknown>()
  onRecovered = (_path: string) => {}
  onChanged = (_list: NotebookSummary[]) => {}

  constructor(
    root: string,
    private trash: (path: string) => Promise<void>
  ) {
    this.root = join(root, 'sessions')
    this.removed = join(root, 'removed')
    this.settings = new Settings(root)
  }

  // Serialize complete mutations, including their metadata updates and directory moves.
  private queue<T>(job: () => Promise<T>) {
    const next = this.tail.then(job)
    this.tail = next.then(
      () => {},
      () => {}
    )
    return next
  }

  private path(id: string, file: string) {
    return join(this.root, notebookIdSchema.parse(id), file)
  }

  private get(id: string) {
    const meta = this.books.get(id)
    if (!meta) throw new Error('Notebook unavailable')
    return meta
  }

  async emptyTrash() {
    for (const entry of await readdir(this.removed, { withFileTypes: true })) {
      if (!entry.isDirectory() || !notebookIdSchema.safeParse(entry.name).success) continue
      const path = join(this.removed, entry.name)
      const home = this.path(entry.name, '')
      try {
        const meta = metaSchema.safeParse(await readJson(join(path, 'meta.json')).catch(() => null)).data
        if (meta) await this.abandon(meta)
        // The Finder's Put Back returns it to where it was last, and the next launch finds it only here.
        await rename(path, home)
        await this.trash(home).catch(async (error) => {
          await rename(home, path)
          throw error
        })
      } catch (error) {
        console.error(error)
      }
    }
  }

  /** The conversations that notebooks have. Not known if one of them could not be read. */
  get inUse() {
    if (this.isPartial) return
    return new Set([...this.books.values()].flatMap((book) => book.acpSessionId ?? []))
  }

  /**
   * Remembers a conversation that is about to lose its notebook: a crash in between must not leave it behind.
   * Only for Claude, which keeps its copies among the student's own. Antigravity's are in Inkshell's folder.
   */
  private async abandon({ acpSessionId: id, provider }: Meta) {
    if (!id || provider !== 'claude') return
    const before = this.settings.value.abandoned ?? []
    if (before.some((old) => old.id === id)) return
    const abandoned = [...before, { provider, id }]
    await this.settings.update({ abandoned }).catch(console.error)
  }

  /** What this provider may delete. Never a conversation that a notebook still has, whatever was remembered. */
  abandoned(provider: Provider) {
    const { inUse } = this
    if (!inUse) return []
    return (this.settings.value.abandoned ?? []).filter((old) => old.provider === provider && !inUse.has(old.id)).map(({ id }) => id)
  }

  /** These are gone. */
  async forget(provider: Provider, ids: string[]) {
    const left = (this.settings.value.abandoned ?? []).filter((old) => old.provider !== provider || !ids.includes(old.id))
    await this.settings.update({ abandoned: left.length ? left : undefined })
  }

  // Never replace a damaged document unless its exact original bytes have
  // been saved separately. Repair the working file so recovery runs once.
  private async repair(path: string, bytes: Buffer, replacement: string) {
    const { dir, name, ext } = parse(path)
    const copy = join(dir, name + '.damaged-' + Date.now() + '-' + randomUUID() + ext)
    await writeFile(copy, bytes, { flag: 'wx', mode: 0o600, flush: true })
    await atomicWrite(path, replacement)
    this.onRecovered(copy)
  }

  private async readMeta(id: string) {
    const path = this.path(id, 'meta.json')
    const file = await readDocument(path)
    const parsed = metaSchema.safeParse(file?.value)
    if (parsed.success && parsed.data.id === id) return parsed.data
    const value = record(file?.value) ? file.value : {}
    const recovered = metaSchema.parse({
      id,
      title: 'Recovered notebook',
      named: true,
      createdAt: 0,
      updatedAt: 0
    })
    for (const key of [
      'title',
      'named',
      'createdAt',
      'updatedAt',
      'preview',
      'scroll',
      'acpSessionId',
      'provider'
    ] as const) {
      const field = metaSchema.shape[key].safeParse(value[key])
      if (field.success) Object.assign(recovered, { [key]: field.data })
    }
    if (file) await this.repair(path, file.bytes, JSON.stringify(recovered))
    return recovered
  }

  async init() {
    for (const dir of [this.root, this.removed]) await mkdir(dir, { recursive: true, mode: 0o700 })
    await this.settings.load()
    await this.emptyTrash()
    for (const entry of await readdir(this.root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !notebookIdSchema.safeParse(entry.name).success) continue
      try {
        this.books.set(entry.name, await this.readMeta(entry.name))
        await clearUnfinished(this.path(entry.name, ''), notebookFiles)
      } catch (error) {
        this.isPartial = true
        console.error(error)
      }
    }
    if (!this.books.size) await this.create()
  }

  list() {
    return [...this.books.values()].sort((a, b) => b.updatedAt - a.updatedAt).map(summary)
  }

  get current() {
    const last = this.settings.value.last
    return last && this.books.has(last) ? last : this.list()[0]!.id
  }

  private async commit(meta: Meta, notify = true) {
    await atomicWrite(this.path(meta.id, 'meta.json'), JSON.stringify(meta))
    this.books.set(meta.id, meta)
    if (notify) this.onChanged(this.list())
  }

  private async blank(): Promise<Notebook> {
    const id = randomUUID()
    const now = Date.now()
    const meta = metaSchema.parse({ id, title: 'New notebook', named: false, createdAt: now, updatedAt: now })
    await mkdir(this.path(id, ''), { mode: 0o700 })
    try {
      await atomicWrite(this.path(id, 'scene.excalidraw'), emptyScene)
      await atomicWrite(this.path(id, 'messages.json'), '[]')
      await this.commit(meta)
    } catch (error) {
      // Half a notebook would come back at the next launch as a recovered one.
      if (!this.books.has(id)) await rm(this.path(id, ''), { recursive: true, force: true }).catch(console.error)
      throw error
    }
    this.inspected.add(id)
    await this.settings.update({ last: id })
    return { ...summary(meta), scroll: meta.scroll, messages: [], scene: null, activeTurn: null }
  }

  create() {
    return this.queue(() => this.blank())
  }

  private async messages(id: string) {
    const path = this.path(id, 'messages.json')
    const file = await readDocument(path)
    if (!file) return []
    const messages: Message[] = []
    const data = file.value
    if (Array.isArray(data))
      for (const item of data) {
        const parsed = messageSchema.safeParse(item)
        if (parsed.success) messages.push(parsed.data)
      }
    if (!Array.isArray(data) || data.length !== messages.length)
      await this.repair(path, file.bytes, JSON.stringify(messages))
    return messages
  }

  private async scene(id: string) {
    const path = this.path(id, 'scene.excalidraw')
    const file = await readDocument(path)
    if (!file) return null
    if (!sceneSchema.safeParse(file.value).success) {
      await this.repair(path, file.bytes, emptyScene)
      this.inspected.add(id)
      return null
    }
    this.inspected.add(id)
    return file.text === emptyScene ? null : file.text
  }

  open(id?: string) {
    return this.queue(async (): Promise<Notebook> => {
      const meta = this.get(id ?? this.current)
      const scene = await this.scene(meta.id)
      const messages = await this.messages(meta.id)
      const observed = await readJson(this.path(meta.id, 'seen.json')).catch(() => null)
      await this.settings.update({ last: meta.id })
      return {
        ...summary(meta),
        scroll: meta.scroll,
        messages,
        seenInk: seenInk(memorySchema.safeParse(observed).data),
        activeTurn: null,
        scene
      }
    })
  }

  rename({ notebookId, title }: RenameNotebook) {
    return this.queue(async () => {
      const meta = { ...this.get(notebookId), title, named: true, updatedAt: Date.now() }
      await this.commit(meta)
      return summary(meta)
    })
  }

  save({ notebookId, scene, scroll, preview }: SaveNotebook) {
    return this.queue(async () => {
      const meta = this.get(notebookId)
      try {
        sceneSchema.parse(JSON.parse(scene))
        if (!this.inspected.has(notebookId)) await this.scene(notebookId)
        await atomicWrite(this.path(meta.id, 'scene.excalidraw'), scene)
        this.inspected.add(notebookId)
        await this.commit({ ...meta, scroll, preview, updatedAt: Date.now() })
        this.unsaved.delete(notebookId)
      } catch (error) {
        // A later read or metadata write cannot make this board safe to close.
        this.unsaved.set(notebookId, error)
        throw error
      }
    })
  }

  drawing(id: string) {
    return this.queue(async () => {
      const data = await readFile(this.path(this.get(id).id, 'scene.excalidraw'), 'utf8')
      sceneSchema.parse(JSON.parse(data))
      return data
    })
  }

  private sessionOf({ acpSessionId, provider }: Meta, wanted: Provider) {
    return provider === wanted ? acpSessionId : null
  }

  append(id: string, message: Message, memory?: Memory) {
    return this.queue(async () => {
      const meta = this.get(id)
      const [messages, observations] = await Promise.all([
        this.messages(id),
        message.author === 'student' ? readJson(this.path(id, 'seen.json')) : null
      ])
      const existing = messages.find((m) => m.id === message.id)
      if (existing && (existing.text !== message.text || existing.author !== message.author))
        throw new Error('Message ID already in use')
      if (!existing) {
        messages.push(message)
        await atomicWrite(this.path(id, 'messages.json'), JSON.stringify(messages))
      }
      const title = !meta.named && message.author === 'student' && titleFrom(message.text)
      // A lost observation cache costs another capture, never a saved reply.
      await Promise.all([
        this.commit({ ...meta, ...(title ? { title, named: true } : {}), updatedAt: Date.now() }),
        memory && atomicWrite(this.path(id, 'seen.json'), JSON.stringify(memory)).catch(console.error)
      ])
      return {
        sessionFor: (provider: Provider) => this.sessionOf(meta, provider),
        history: messages.filter((m) => m.id !== message.id),
        memory: observations ? memorySchema.safeParse(observations).data : undefined
      }
    })
  }

  /** What to have ready before the student says anything. */
  lastSession(provider: Provider) {
    const id = this.sessionOf(this.get(this.current), provider)
    return { key: this.current, id, mode: this.settings.value.mode, ...this.settings.choice(provider) }
  }

  setSession(id: string, acpSessionId: string, provider: Provider) {
    return this.queue(async () => {
      const before = this.get(id)
      if (before.acpSessionId !== acpSessionId) await this.abandon(before)
      await this.commit({ ...before, acpSessionId, provider }, false)
    })
  }

  remove(id: string) {
    return this.queue(async () => {
      this.get(id)
      const current = this.current
      if (this.books.size === 1) await this.blank()
      await rename(this.path(id, ''), join(this.removed, id))
      this.books.delete(id)
      this.inspected.delete(id)
      this.unsaved.delete(id)
      this.recoverable.add(id)
      if (current === id) await this.settings.update({ last: this.current })
      this.onChanged(this.list())
    })
  }

  restore(id: string) {
    return this.queue(async () => {
      if (!this.recoverable.has(id)) throw new Error('No such removed notebook')
      const source = join(this.removed, id)
      const destination = this.path(id, '')
      await rename(source, destination)
      const meta = await this.readMeta(id).catch(async (error) => {
        await rename(destination, source)
        throw error
      })
      this.books.set(id, meta)
      this.recoverable.delete(id)
      this.onChanged(this.list())
      return summary(meta)
    })
  }

  discardFailedSave(id: string) {
    this.unsaved.delete(id)
  }

  async drain() {
    await this.tail
    await this.settings.drain()
    if (this.unsaved.size) throw this.unsaved.values().next().value
  }
}
