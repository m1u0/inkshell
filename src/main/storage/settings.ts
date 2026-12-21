import { randomUUID } from 'node:crypto'
import { open, readFile, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { Provider } from '../../shared/types'
import { providerSchema, settingsSchema } from '../../shared/schemas'

export async function atomicWrite(path: string, data: string | Uint8Array) {
  const tmp = path + '.' + randomUUID() + '.tmp'
  const file = await open(tmp, 'wx', 0o600)
  try {
    try {
      await file.writeFile(data)
      await file.sync()
    } finally {
      await file.close()
    }
    await rename(tmp, path)
  } catch (error) {
    await unlink(tmp).catch(() => {})
    throw error
  }
}

export async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

const schema = z.object({
  theme: settingsSchema.shape.theme.catch('system'),
  cursor: settingsSchema.shape.cursor.catch('dot'),
  card: settingsSchema.shape.card.catch(null),
  last: z.uuid().nullable().catch(null),
  mode: z.enum(['socratic', 'partner']).catch('socratic'),
  /** Unset until the student picks one. Until then it is whichever is installed. */
  provider: providerSchema.optional().catch(undefined),
  /** For Antigravity, which came first. */
  model: z.string().catch('gemini-4-neon'),
  effort: z.string().catch('low'),
  claude: z.object({ model: z.string(), effort: z.string() }).catch({ model: 'default', effort: 'low' }),
  bounds: z
    .object({ x: z.int(), y: z.int(), width: z.int().positive(), height: z.int().positive() })
    .optional()
    .catch(undefined)
})
type Preferences = z.infer<typeof schema>

export class Settings {
  value = schema.parse({})
  private writing = Promise.resolve()
  private path: string
  constructor(root: string) {
    this.path = join(root, 'settings.json')
  }

  async load() {
    const result = schema.safeParse(await readJson(this.path))
    if (result.success) this.value = result.data
  }

  update(change: Partial<Preferences>) {
    this.value = { ...this.value, ...change }
    const data = JSON.stringify(this.value)
    const save = () => atomicWrite(this.path, data)
    this.writing = this.writing.then(save, save)
    return this.writing
  }

  /** The model and thinking level are chosen for each provider. */
  choice(provider: Provider) {
    const { model, effort, claude } = this.value
    return provider === 'claude' ? claude : { model, effort }
  }
  choose(provider: Provider, change: { model?: string; effort?: string }) {
    return this.update(provider === 'claude' ? { claude: { ...this.value.claude, ...change } } : change)
  }

  drain() {
    return this.writing
  }
}
