import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { access } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { createInterface } from 'node:readline'
import { z } from 'zod'
import type { BoardMark, Message, TurnRequest, TutorErrorKind, TutorStatus } from '../../shared/types'
import type { CanvasServer } from '../mcp/server'
import type { Dispatch } from '../mcp/tools'
import { decidePermission, prepareProfile } from './permissions'
import type { TurnActivity } from './activity'
import { promptBlocks, recordCapture, selectedInk, type Memory, type TutorMode } from './context'
import { systemPrompt } from './prompts'

const configSchema = z.array(
  z.object({
    id: z.string(),
    currentValue: z.string(),
    options: z.array(z.object({ value: z.string(), name: z.string() }))
  })
)
export type Config = z.infer<typeof configSchema>
interface Preferences {
  mode: TutorMode
  model: string
  effort: string
}
interface Target extends Preferences {
  key: string
  id: string | null
}
interface Turn extends Preferences {
  activity: TurnActivity
  request: TurnRequest
  history: Message[]
  sessionId: string | null
  memory?: Memory
  signal: AbortSignal
  persist: (id: string) => Promise<void>
  dispatch: Dispatch
  text: (text: string) => void
}
type Route = ReturnType<CanvasServer['route']>
interface Session {
  id: string
  route: Route
  config: Config
  mode: TutorMode
  turn?: Turn
  tools?: Dispatch
  settling?: Promise<void>
}
type RpcResult = Record<string, unknown>
interface Pending {
  finish: (error?: Error, result?: RpcResult) => void
  reset: () => void
  sessionId?: string
  update?: (update: RpcResult) => void
}

class Failure extends Error {
  constructor(
    readonly kind: TutorErrorKind,
    message: string
  ) {
    super(message)
  }
}

export function tutorError(error: unknown) {
  const detail = (error instanceof Error ? error.message : String(error)).slice(0, 300)
  let kind: TutorErrorKind = 'unknown'
  if (error instanceof Failure) kind = error.kind
  else if (
    /unauthenticated|authenticat(?:ion required|e)|logged out|login required|sign.?in|401|invalid_grant/i.test(
      detail
    )
  )
    kind = 'signed-out'
  else if (/429|quota|rate.limit|resource.exhausted|usage.limit/i.test(detail)) kind = 'limit'
  else if (/timeout|timed out|deadline exceeded/i.test(detail)) kind = 'timeout'
  else if (
    /unavailable|offline|network|no such host|connection|enotfound|econn|dns|fetch failed/i.test(detail)
  )
    kind = 'offline'
  return { kind, detail }
}

const directories = [
  ...new Set(
    [
      ...(process.env.PATH ?? '').split(delimiter),
      join(homedir(), '.local/bin'),
      join(homedir(), 'bin'),
      '/opt/homebrew/bin',
      '/usr/local/bin',
      '/usr/bin',
      '/bin',
      '/usr/sbin',
      '/sbin'
    ].filter((path) => path.startsWith('/'))
  )
]
async function executable() {
  const paths = process.env.INKSHELL_AGY_PATH
    ? [process.env.INKSHELL_AGY_PATH]
    : directories.map((dir) => join(dir, 'agy'))
  for (const path of paths) {
    try {
      await access(path, constants.X_OK)
      return path
    } catch {
      /* search remaining paths */
    }
  }
  throw new Error('agy not found')
}

// The process and its sessions are shared. Cancel this wait without killing
// useful setup work or allowing a late completion to send the cancelled prompt.
function duringTurn<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const cancel = () => reject(new Error('Turn cancelled'))
    if (signal.aborted) cancel()
    else signal.addEventListener('abort', cancel, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel))
  })
}

export class AcpClient {
  private child?: ChildProcessWithoutNullStreams
  private login?: ChildProcessWithoutNullStreams
  private stopping = new Set<Promise<void>>()
  private signingIn?: Promise<void>
  private starting?: Promise<void>
  private checking?: Promise<TutorStatus>
  private nextId = 1
  private pending = new Map<number, Pending>()
  private sessions = new Map<string, Session>()
  private preparing = new Map<string, Promise<Session>>()
  private menuConfig?: Config
  private cwd = ''
  private closed = false
  private canResume = true
  private env = { ...process.env, PATH: directories.join(delimiter) }
  onConfig = (_config: Config) => {}
  onStatus = (_status: TutorStatus) => {}
  status: TutorStatus = { state: 'checking' }

  constructor(
    private root: string,
    private server: CanvasServer,
    private last: () => Target,
    private timeout = 180_000
  ) {}

  private setStatus(status: TutorStatus) {
    this.status = status
    this.onStatus(status)
    return status
  }

  check() {
    if (this.checking) return this.checking
    this.setStatus({ state: 'checking' })
    this.checking = this.preflight().finally(() => {
      this.checking = undefined
    })
    return this.checking
  }

  private async preflight(): Promise<TutorStatus> {
    try {
      if (!this.pending.size && ![...this.sessions.values()].some((session) => session.turn))
        this.disconnect()
      await this.connect()
      await this.prepare(this.last())
      return this.setStatus({ state: 'ready' })
    } catch (error) {
      const { kind, detail } = tutorError(error)
      return this.setStatus(
        detail === 'agy not found'
          ? { state: 'missing' }
          : kind === 'signed-out'
            ? { state: 'signed-out' }
            : { state: 'broken', detail }
      )
    }
  }

  signIn() {
    if (this.login || this.closed || this.signingIn) return this.signingIn
    this.signingIn = this.startLogin().finally(() => {
      this.signingIn = undefined
    })
    return this.signingIn
  }

  private async startLogin() {
    this.setStatus({ state: 'signing-in' })
    try {
      const path = await executable()
      const { cwd, profile } = await prepareProfile(this.root)
      if (this.closed) return
      const child = (this.login = spawn(path, ['acp', '--login', '--gemini-dir=' + profile], {
        cwd,
        env: this.env
      }))
      child.stdout.resume()
      child.stderr.resume()
      child.once('error', () => {})
      child.once('close', () => {
        this.login = undefined
        if (!this.closed) void this.check()
      })
    } catch (error) {
      this.setStatus({ state: 'broken', detail: tutorError(error).detail })
    }
  }

  private connect() {
    if (this.starting) return this.starting
    if (this.child) return Promise.resolve()
    this.starting = this.launch()
      .catch((error) => {
        this.disconnect()
        throw error
      })
      .finally(() => {
        this.starting = undefined
      })
    return this.starting
  }

  private async launch() {
    // A failed executable lookup must not leave profile writes running.
    const path = await executable()
    if (this.closed) throw new Error('Shutting down')
    const { cwd, profile } = await prepareProfile(this.root)
    if (this.closed) throw new Error('Shutting down')
    this.cwd = cwd
    const child = (this.child = spawn(
      path,
      [
        'acp',
        '--stdio',
        '--sandbox',
        '--disable-telemetry',
        '--include-default-customizations=false',
        '--gemini-dir=' + profile,
        '--agent=inkshell'
      ],
      { cwd, env: this.env }
    ))
    const lost = () => {
      if (child === this.child) this.disconnect()
    }
    child.once('error', lost)
    child.once('exit', lost)
    child.stdin.on('error', lost)
    child.stderr.resume()
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (this.child !== child) return
      try {
        this.receive(JSON.parse(line))
      } catch {
        /* Ignore malformed stdout lines. */
      }
    })
    const result = await this.rpc('initialize', {
      protocolVersion: 1,
      clientCapabilities: {},
      clientInfo: { name: 'inkshell', version: '1.0.0' }
    })
    const caps = z
      .object({
        promptCapabilities: z.object({ image: z.literal(true) }),
        mcpCapabilities: z.object({ http: z.literal(true) }),
        sessionCapabilities: z.object({ resume: z.unknown().optional() }).optional(),
        loadSession: z.boolean().optional()
      })
      .safeParse(result.agentCapabilities)
    if (result.protocolVersion !== 1 || !caps.success)
      throw new Error('agy requires ACP v1, image prompts and HTTP MCP')
    this.canResume = !!caps.data.sessionCapabilities?.resume || !caps.data.loadSession
  }

  private disconnect() {
    const child = this.child
    this.child = undefined
    for (const pending of this.pending.values()) pending.finish(new Failure('crashed', 'agy exited'))
    for (const session of this.sessions.values()) session.route.revoke()
    this.preparing.clear()
    this.sessions.clear()
    this.stop(child)
  }

  private stop(child?: ChildProcessWithoutNullStreams) {
    if (!child || child.exitCode !== null || child.signalCode !== null || child.pid === undefined) return
    const stopped = new Promise<void>((resolve) => {
      const force = setTimeout(() => child.kill('SIGKILL'), 1500)
      force.unref()
      child.once('exit', () => {
        clearTimeout(force)
        resolve()
      })
      child.stdin.end()
      child.kill()
    })
    this.stopping.add(stopped)
    void stopped.then(() => this.stopping.delete(stopped))
  }

  async close() {
    this.closed = true
    this.stop(this.login)
    this.disconnect()
    await Promise.allSettled([this.signingIn, this.starting, this.checking, ...this.stopping])
  }

  private write(body: object) {
    this.child?.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...body }) + '\n')
  }

  private rpc(method: string, params: RpcResult, update?: Pending['update'], signal?: AbortSignal) {
    return new Promise<RpcResult>((resolve, reject) => {
      if (!this.child) return reject(new Failure('crashed', 'agy unavailable'))
      const id = this.nextId++
      let timer: NodeJS.Timeout
      const finish: Pending['finish'] = (error, result) => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', cancel)
        this.pending.delete(id)
        if (error) reject(error)
        else resolve(result ?? {})
      }
      const cancel = () => {
        this.write({ method: 'session/cancel', params: { sessionId: params.sessionId } })
        clearTimeout(timer)
        // Wait for the terminal response so late chunks cannot enter a later turn.
        timer = setTimeout(() => {
          finish(new Error('Cancelled'))
          this.disconnect()
        }, 2000)
      }
      const reset = () => {
        if (signal?.aborted) return
        clearTimeout(timer)
        timer = setTimeout(
          () => {
            finish(new Failure('timeout', method + ' timed out'))
            this.disconnect()
          },
          update ? this.timeout : Math.min(this.timeout, 30_000)
        )
      }
      signal?.throwIfAborted()
      signal?.addEventListener('abort', cancel, { once: true })
      this.pending.set(id, { finish, reset, update, sessionId: params.sessionId as string | undefined })
      reset()
      this.write({ id, method, params })
    })
  }

  private receive(message: {
    id?: number
    method?: string
    params?: RpcResult
    error?: { message: string; code: number }
    result?: RpcResult
  }) {
    const { method, id, params, result, error } = message
    if (!method && id != null) {
      this.pending.get(id)?.finish(error ? new Error(error.code + ' ' + error.message) : undefined, result)
      return
    }
    const sessionId = params?.sessionId
    const session = [...this.sessions.values()].find((s) => s.id === sessionId)
    if (method === 'session/request_permission') {
      const server = session?.turn && !session.turn.signal.aborted ? session.route.config.name : undefined
      session?.turn?.activity.call(params?.toolCall)
      this.write({ id, result: decidePermission(params, server) })
    } else if (id != null) {
      this.write({ id, error: { code: -32601, message: 'Unsupported client method' } })
    } else if (method === 'session/update' && params?.update && session?.turn) {
      for (const pending of this.pending.values())
        if (pending.sessionId === sessionId && pending.update) {
          pending.reset()
          pending.update(params.update as RpcResult)
        }
    }
  }

  private async resume(id: string, mode: TutorMode) {
    try {
      return await this.openSession(id, mode)
    } catch (error) {
      // An expired or unreadable conversation can be reconstructed locally.
      // Keep the original id for transient connectivity and login failures.
      if (tutorError(error).kind !== 'unknown') throw error
    }
  }

  private async openSession(id: string | null, mode: TutorMode): Promise<Session> {
    const session: Session = {
      mode,
      id: id ?? '',
      config: [],
      route: this.server.route(
        () => session.tools,
        (name, args) => session.turn?.activity.mcp(name, args)
      )
    }
    try {
      const method = id ? (this.canResume ? 'session/resume' : 'session/load') : 'session/new'
      const result = await this.rpc(method, {
        ...(id && { sessionId: id }),
        cwd: this.cwd,
        mcpServers: [session.route.config],
        _meta: { antigravity: { systemPrompt: { append: systemPrompt(mode, session.route.config.name) } } }
      })
      session.id = z
        .string()
        .min(1)
        .parse(result.sessionId ?? id)
      session.config = configSchema.parse(result.configOptions ?? [])
      return session
    } catch (error) {
      session.route.revoke()
      throw error
    }
  }

  // Opening a notebook never waits for agy. A send during startup joins the
  // same preparation, including a session resume and any model change.
  async warm() {
    await this.checking
    if (this.closed || this.status.state !== 'ready') return
    try {
      await this.connect()
      await this.prepare(this.last())
    } catch {
      // A speculative failure is retried by run(), which owns turn errors.
    }
  }

  private async prepare(target: Target): Promise<Session> {
    while (this.preparing.has(target.key)) await this.preparing.get(target.key)
    const existing = this.sessions.get(target.key)
    if (existing?.turn) return existing

    const job = this.prepareSession(target)
    this.preparing.set(target.key, job)
    try {
      return await job
    } finally {
      if (this.preparing.get(target.key) === job) this.preparing.delete(target.key)
    }
  }

  private async prepareSession(target: Target) {
    const { key, mode } = target
    const child = this.child
    let session = this.sessions.get(key)
    // Ignore late chunks until agy acknowledges the previous cancel.
    if (session?.settling) await session.settling
    let id = target.id
    // agy reads _meta on resume. Preserve the conversation when the tutor
    // mode changes by reopening the same session with the new instructions.
    if (session && session.mode !== mode) {
      id = session.id
      await this.rpc('session/close', { sessionId: id })
      session.route.revoke()
      this.sessions.delete(key)
      session = undefined
    }
    if (!session && id) session = await this.resume(id, mode)
    session ??= await this.openSession(null, mode)
    if (!child || child !== this.child) {
      session.route.revoke()
      throw new Failure('crashed', 'agy exited during setup')
    }
    this.sessions.set(key, session)
    await this.configure(session, target)
    if (this.menuConfig !== session.config && this.last().key === key) {
      this.menuConfig = session.config
      this.onConfig(session.config)
    }
    return session
  }

  private async configure(session: Session, turn: Preferences) {
    for (const [configId, value] of [
      ['mode', 'default'],
      ['model', turn.model],
      ['thought_level', turn.effort]
    ] as const) {
      const option = session.config.find((c) => c.id === configId)
      if (!option || option.currentValue === value || !option.options.some((o) => o.value === value)) continue
      const result = await this.rpc('session/set_config_option', { sessionId: session.id, configId, value })
      session.config = configSchema.parse(result.configOptions)
    }
  }

  async run(turn: Turn) {
    const { signal } = turn
    if (this.checking) await duringTurn(signal, this.checking)
    let id = turn.sessionId
    for (let attempt = 0; ; attempt++) {
      try {
        signal.throwIfAborted()
        await duringTurn(signal, this.connect())
        const key = turn.request.notebookId
        const session = await duringTurn(
          signal,
          this.prepare({
            key,
            id,
            mode: turn.mode,
            model: turn.model,
            effort: turn.effort
          })
        )
        const fresh = id !== session.id
        id = session.id
        session.turn = turn
        try {
          return await this.prompt(session, turn, fresh)
        } finally {
          session.turn = undefined
          session.tools = undefined
        }
      } catch (error) {
        if (turn.signal.aborted || this.closed) throw error
        const { kind } = tutorError(error)
        if (kind === 'signed-out') this.setStatus({ state: 'signed-out' })
        if (kind !== 'crashed' || attempt) throw error
        turn.activity.starting()
      }
    }
  }

  private trackTools(turn: Turn, seen: Map<string, BoardMark>): Dispatch {
    const attemptId = randomUUID()
    return async (command, signal) => {
      if (command.type === 'highlight') command = { ...command, attemptId }
      if (command.type === 'remove' && command.objectId === 'selection') {
        const selection = selectedInk(turn.request)
        if (!selection.length)
          return { ok: false, code: 'not-yours', message: 'Ask the student to select the ink with Select first.' }
        command = { ...command, selection }
      }
      const result = await turn.dispatch(command, signal)
      if (!result.ok) return result
      if (result.type === 'capture' && command.type === 'capture') recordCapture(seen, result, command.area)
      if (result.type === 'removed') {
        if (command.type === 'remove') for (const mark of command.selection ?? []) seen.delete(mark.id)
        for (const [key, mark] of seen) if (mark.objectId === result.objectId) seen.delete(key)
      }
      if (result.type === 'placed' && 'label' in command) {
        const replaced = new Set(result.replacedObjectIds)
        for (const [key, mark] of seen) if (mark.objectId && replaced.has(mark.objectId)) seen.delete(key)
        // The next BoardState replaces this provisional group with exact
        // per-element versions. An immediate undo is still detectable.
        seen.set(result.objectId, {
          author: 'tutor',
          id: result.objectId,
          objectId: result.objectId,
          bounds: result.bounds,
          changedAt: Date.now(),
          version: 0,
          color: null,
          label: command.label,
          kind: command.type === 'place' ? command.kind : command.type === 'highlight' ? 'highlight' : 'elements',
          ...(command.type === 'place' && {
            role: command.role,
            content: command.role === 'problem' ? command.content : undefined
          })
        })
      }
      return result
    }
  }

  private async prompt(session: Session, turn: Turn, fresh: boolean) {
    const server = session.route.config.name
    const previous: Memory =
      turn.memory?.sessionId === session.id ? turn.memory : { sessionId: session.id, marks: [], age: -1 }
    // A new session ID must be durable before prompting. Its fsync can run
    // concurrently with capture, which only reads the board.
    const [{ blocks, seen, age }] = await duringTurn(
      turn.signal,
      Promise.all([
        promptBlocks(server, turn.request, fresh ? turn.history : [], previous, turn.dispatch),
        fresh ? turn.persist(session.id) : undefined
      ])
    )
    if (this.sessions.get(turn.request.notebookId) !== session)
      throw new Failure('crashed', 'agy exited during capture')
    const dispatch = this.trackTools(turn, seen)
    const attempt = new AbortController()
    session.tools = (command, call) => {
      if (session.turn !== turn || turn.signal.aborted) throw new Error('No active turn')
      return dispatch(command, call ? AbortSignal.any([call, attempt.signal]) : attempt.signal)
    }
    let usage = previous.usage
    let compacted = false
    let text = ''
    let separate = false
    let timer: NodeJS.Timeout | undefined
    const emit = () => {
      timer = undefined
      turn.text(text.trim())
    }
    try {
      const response = this.rpc(
        'session/prompt',
        { sessionId: session.id, prompt: blocks },
        (update) => {
          if (turn.signal.aborted) return
          turn.activity.update(update)
          if (String(update.sessionUpdate).includes('compact')) compacted = true
          if (update.sessionUpdate === 'usage_update' && typeof update.used === 'number') {
            if (update.used > 0) {
              if (usage && update.used < usage * 0.7) compacted = true
              usage = update.used
            }
          }
          if (update.sessionUpdate === 'tool_call') separate = !!text
          if (update.sessionUpdate !== 'agent_message_chunk') return
          const block = update.content as { type?: string; text?: string }
          if (block?.type !== 'text' || !block.text) return
          if (separate) text = text.trimEnd() + '\n\n'
          separate = false
          text += block.text
          if (!timer) timer = setTimeout(emit, 16)
        },
        turn.signal
      )
      turn.activity.sent(blocks.length > 1, server)
      session.settling = response.then(
        () => {},
        () => {}
      )
      const result = await duringTurn(turn.signal, response)
      if (result.stopReason === 'cancelled') throw new Error('Turn cancelled')
      if (!text.trim()) throw new Error('No tutor response: ' + result.stopReason)
      const memory: Memory = {
        sessionId: session.id,
        usage,
        age: compacted ? -1 : age,
        // The UI still needs the reviewed versions. age=-1 requests a fresh vision pass.
        marks: [...seen.values()]
      }
      return { text: text.trim(), memory }
    } finally {
      attempt.abort()
      if (timer) {
        clearTimeout(timer)
        emit()
      }
    }
  }
}
