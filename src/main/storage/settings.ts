import { randomUUID } from 'node:crypto'
import { open, readFile, readdir, rename, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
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

/**
 * Removes what a crash left of writes to these files that never finished. Only names made by `atomicWrite`, and only
 * beside the whole file they were meant to replace.
 */
export async function clearUnfinished(dir: string, files: string[]) {
  const names = await readdir(dir)
  for (const file of files) {
    if (!names.includes(file)) continue
    for (const name of names) {
      const isOurs = name.startsWith(file + '.') && name.endsWith('.tmp')
      if (isOurs && z.uuid().safeParse(name.slice(file.length + 1, -4)).success) await unlink(join(dir, name))
    }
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

/** What each tutor uses until the student picks something else. */
export const DEFAULTS: Record<Provider, { model: string; effort: string }> = {
  antigravity: { model: 'gemini-4-neon', effort: 'medium' },
  claude: { model: 'claude-opus-5-6', effort: 'medium' }
}
/** Only what the student picked, so that a new default reaches everyone who did not. */
const choiceSchema = z.object({ model: z.string().optional(), effort: z.string().optional() }).catch({})

const schema = z.object({
  theme: settingsSchema.shape.theme.catch('system'),
  cursor: settingsSchema.shape.cursor.catch('dot'),
  card: settingsSchema.shape.card.catch(null),
  last: z.uuid().nullable().catch(null),
  mode: z.enum(['socratic', 'partner']).catch('socratic'),
  /** Unset until the student picks one. Until then it is whichever is installed. */
  provider: providerSchema.optional().catch(undefined),
  antigravity: choiceSchema,
  claude: choiceSchema,
  /** Conversations no notebook has any more, until their provider has deleted its copy. */
  abandoned: z.array(z.object({ provider: providerSchema, id: z.string() })).optional().catch(undefined),
  bounds: z
    .object({ x: z.int(), y: z.int(), width: z.int().positive(), height: z.int().positive() })
    .optional()
    .catch(undefined)
})
type Preferences = z.infer<typeof schema>

/** Version 1.0.0 saved its defaults as if they had been picked, and Antigravity's outside any provider. */
function upgrade(saved: unknown) {
  if (!saved || typeof saved !== 'object' || !('model' in saved || 'effort' in saved)) return saved
  const { model, effort, claude, ...rest } = saved as Record<string, unknown>
  const picked = (values: object, defaults: Record<string, string>) =>
    Object.fromEntries(Object.entries(values).filter(([key, value]) => value && value !== defaults[key]))
  return {
    ...rest,
    antigravity: picked({ model, effort }, { model: 'gemini-4-neon', effort: 'low' }),
    claude: picked(claude ?? {}, { model: 'default', effort: 'low' })
  }
}

export class Settings {
  value = schema.parse({})
  private writing = Promise.resolve()
  private path: string
  constructor(root: string) {
    this.path = join(root, 'settings.json')
  }

  async load() {
    await clearUnfinished(dirname(this.path), ['settings.json']).catch(console.error)
    const result = schema.safeParse(upgrade(await readJson(this.path)))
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
    return { ...DEFAULTS[provider], ...this.value[provider] }
  }
  choose(provider: Provider, change: { model?: string; effort?: string }) {
    return this.update({ [provider]: { ...this.value[provider], ...change } })
  }

  drain() {
    return this.writing
  }
}
