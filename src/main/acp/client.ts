import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { z } from 'zod'
import type { BoardMark, Message, TurnRequest, TutorErrorKind, TutorState } from '../../shared/types'
import type { CanvasServer } from '../mcp/server'
import type { Dispatch } from '../mcp/tools'
import { envOf, findCommand, serverOf, type AgentKind } from './agent'
import { decidePermission } from './permissions'
import type { TurnActivity } from './activity'
import { promptBlocks, recordCapture, selectedInk, type Memory, type TutorMode } from './context'
import { systemPrompt } from './prompts'

const optionSchema = z.object({
  id: z.string(),
  currentValue: z.string(),
  options: z.array(z.object({ value: z.string(), name: z.string() }))
})
export type Config = z.infer<typeof optionSchema>[]
/** Agents may offer other kinds of options too. Those are not for the menu. */
const readConfig = (value: unknown): Config =>
  z.array(z.unknown()).parse(value ?? []).flatMap((option) => optionSchema.safeParse(option).data ?? [])

const listSchema = z.object({
  sessions: z.array(z.object({ sessionId: z.string(), cwd: z.string() })),
  nextCursor: z.string().nullish()
})

interface Preferences {
  mode: TutorMode
  model: string
  effort: string
}
interface Target extends Preferences {
  key: string
  id: string | null
}
export interface Turn extends Preferences {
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
  /** The model last asked for. The agent may list it under another name. */
  model?: string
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

class Missing extends Error {}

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
  else if (/429|-32003|quota|rate.limit|resource.exhausted|usage.limit/i.test(detail)) kind = 'limit'
  else if (/timeout|timed out|deadline exceeded/i.test(detail)) kind = 'timeout'
  else if (
    /unavailable|offline|network|no such host|connection|enotfound|econn|dns|fetch failed/i.test(detail)
  )
    kind = 'offline'
  return { kind, detail }
}

// The process and its sessions are shared. Cancel this wait without killing
// useful setup work or allowing a late completion to send the cancelled prompt.
export function duringTurn<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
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
  private checking?: Promise<TutorState>
  private nextId = 1
  private pending = new Map<number, Pending>()
  private sessions = new Map<string, Session>()
  private preparing = new Map<string, Promise<Session>>()
  private closing = new Map<string, Promise<unknown>>()
  private menuConfig?: Config
  private cwd = ''
  private closed = false
  private canResume = true
  private canDelete = false
  onConfig = (_config: Config) => {}
  onStatus = (_status: TutorState) => {}
  onSignedIn = () => void this.check()
  status: TutorState = { state: 'checking' }

  constructor(
    private kind: AgentKind,
    private root: string,
    private server: CanvasServer,
    private last: () => Target,
    private timeout = 180_000
  ) {}

  private setStatus(status: TutorState) {
    this.status = status
    this.onStatus(status)
    return status
  }

  check() {
    if (this.checking) return this.checking
    // Looking again can take a moment, and how to install it should stay in sight.
    if (this.status.state !== 'missing') this.setStatus({ state: 'checking' })
    this.checking = this.preflight().finally(() => {
      this.checking = undefined
    })
    return this.checking
  }

  private async preflight(): Promise<TutorState> {
    try {
      this.rest()
      await this.connect()
      await this.prepare(this.last())
      return this.setStatus({ state: 'ready' })
    } catch (error) {
      const { kind, detail } = tutorError(error)
      return this.setStatus(
        error instanceof Missing
          ? { state: 'missing' }
          : / is too old\b/.test(detail)
            ? { state: 'missing', isOld: true }
            : kind === 'signed-out'
              ? { state: 'signed-out' }
              : { state: 'broken', detail }
      )
    }
  }

  /** Ends the process unless something needs it. The next turn starts it again. */
  rest() {
    if (!this.pending.size && ![...this.sessions.values()].some((session) => session.turn)) this.disconnect()
  }

  /** The student uses another tutor now. A sign-in still open would wait for the browser for good, or start this one again. */
  leave() {
    this.stop(this.login)
    this.login = undefined
    this.rest()
  }

  /** Resolves when what was under way is done, also a turn that was stopped but not yet acknowledged. */
  async settled() {
    const turns = [...this.sessions.values()].map((session) => session.settling)
    await Promise.allSettled([this.signingIn, this.starting, this.checking, ...this.preparing.values(), ...turns])
    await Promise.all(this.closing.values())
  }

  private async find() {
    const path = await findCommand(this.kind)
    if (!path) throw new Missing(this.kind.command + ' not found')
    return path
  }

  /** Called again, it starts over: the student may have closed the browser. */
  signIn() {
    if (this.closed || this.signingIn) return this.signingIn
    this.stop(this.login)
    this.login = undefined
    this.signingIn = this.startLogin().finally(() => {
      this.signingIn = undefined
    })
    return this.signingIn
  }

  private async startLogin() {
    this.setStatus({ state: 'signing-in' })
    try {
      const path = await this.find()
      const { cwd, login } = await this.kind.prepare(this.root)
      if (this.closed) return
      const child = (this.login = spawn(path, login, { cwd, env: envOf(this.kind, path) }))
      child.stdout.resume()
      child.stderr.resume()
      child.once('error', () => {})
      child.once('close', () => {
        if (this.login !== child) return
        this.login = undefined
        if (!this.closed) this.onSignedIn()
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
    const path = await this.find()
    if (this.closed) throw new Error('Shutting down')
    const { cwd, serve } = await this.kind.prepare(this.root)
    if (this.closed) throw new Error('Shutting down')
    this.cwd = cwd
    const { file, args, env } = serverOf(this.kind, path, serve)
    const child = (this.child = spawn(file, args, { cwd, env }))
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
        sessionCapabilities: z
          .object({ resume: z.unknown().optional(), list: z.unknown().optional(), delete: z.unknown().optional() })
          .optional(),
        loadSession: z.boolean().optional(),
        auth: z.object({ status: z.unknown().optional() }).optional()
      })
      .safeParse(result.agentCapabilities)
    if (result.protocolVersion !== 1 || !caps.success)
      throw new Error(this.kind.command + ' requires ACP v1, image prompts and HTTP MCP')
    this.canResume = !!caps.data.sessionCapabilities?.resume || !caps.data.loadSession
    this.canDelete = !!caps.data.sessionCapabilities?.list && !!caps.data.sessionCapabilities.delete
    // Some open a session signed out and only refuse the first message. Ask, so the card can say so now.
    if (caps.data.auth?.status && (await this.rpc('auth/status', {})).state === 'unauthenticated')
      throw new Error('Authentication required')
  }

  private disconnect() {
    const child = this.child
    this.child = undefined
    for (const pending of this.pending.values()) pending.finish(new Failure('crashed', 'The tutor exited'))
    for (const session of this.sessions.values()) session.route.revoke()
    this.preparing.clear()
    this.closing.clear()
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
      if (!this.child) return reject(new Failure('crashed', 'The tutor is unavailable'))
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
        (name, args) => session.turn?.activity.mcp(name, args),
        this.kind.canvas
      )
    }
    try {
      const method = id ? (this.canResume ? 'session/resume' : 'session/load') : 'session/new'
      const result = await this.rpc(method, {
        ...(id && { sessionId: id }),
        cwd: this.cwd,
        mcpServers: [session.route.config],
        _meta: this.kind.meta(systemPrompt(mode, this.kind.provider, session.route.config.name), session.route.config.name)
      })
      session.id = z
        .string()
        .min(1)
        .parse(result.sessionId ?? id)
      session.config = readConfig(result.configOptions)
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
    await this.closing.get(key)
    let id = target.id
    // agy reads _meta on resume. Preserve the conversation when the tutor
    // mode changes by reopening the same session with the new instructions.
    if (session && session.mode !== mode) {
      id = session.id
      await this.closeSession(key, session)
      session = undefined
    }
    if (!session && this.kind.isHeavy)
      for (const [other, idle] of this.sessions)
        if (!idle.turn && !idle.settling && !this.preparing.has(other)) await this.closeSession(other, idle).catch(() => {})
    if (!session && id) session = await this.resume(id, mode)
    session ??= await this.openSession(null, mode)
    if (!child || child !== this.child) {
      session.route.revoke()
      throw new Failure('crashed', 'The tutor exited during setup')
    }
    this.sessions.set(key, session)
    await this.configure(session, target)
    if (this.menuConfig !== session.config && this.last().key === key) {
      this.menuConfig = session.config
      this.onConfig(session.config)
    }
    return session
  }

  private async closeSession(key: string, session: Session) {
    this.sessions.delete(key)
    session.route.revoke()
    const closed = this.rpc('session/close', { sessionId: session.id })
    const settled = closed.catch(() => {}).then(() => {
      if (this.closing.get(key) === settled) this.closing.delete(key)
    })
    this.closing.set(key, settled)
    await closed
  }

  /** Another notebook may have been opened during the turn. It could not end this session then. */
  private release(key: string, session: Session) {
    if (!this.kind.isHeavy) return
    const close = () => {
      const isIdle = this.sessions.get(key) === session && !session.turn && !this.preparing.has(key)
      if (isIdle && this.last().key !== key) void this.closeSession(key, session).catch(() => {})
    }
    if (session.settling) void session.settling.then(close)
    else close()
  }

  /**
   * Has the agent delete its copies of these conversations, if it can. Only those it lists for Inkshell's own folder:
   * the student's other work with the same agent is out of reach, even if an id here were wrong.
   */
  async forget(ids: string[]) {
    if (!this.canDelete) return
    const { cwd } = this
    const ours = new Set<string>()
    let cursor: string | null | undefined
    do {
      const page = listSchema.parse(await this.rpc('session/list', { cwd, ...(cursor && { cursor }) }))
      for (const session of page.sessions) if (session.cwd === cwd) ours.add(session.sessionId)
      cursor = page.nextCursor
    } while (cursor)
    for (const id of ids) {
      if (!ours.has(id)) continue
      // A notebook that has a new conversation may still hold the old one open.
      for (const [key, session] of this.sessions) if (session.id === id) await this.closeSession(key, session)
      await this.rpc('session/delete', { sessionId: id })
    }
  }

  private async configure(session: Session, turn: Preferences) {
    for (const [configId, value] of [
      ['mode', 'default'],
      ['model', turn.model],
      [this.kind.thinking, turn.effort]
    ] as const) {
      const option = session.config.find((c) => c.id === configId)
      if (!option || option.currentValue === value) continue
      const isListed = option.options.some((o) => o.value === value)
      // Claude lists its newest Opus as "opus", but knows it by its full name too.
      if (!isListed && (configId !== 'model' || session.model === value)) continue
      if (configId === 'model') session.model = value
      try {
        const result = await this.rpc('session/set_config_option', { sessionId: session.id, configId, value })
        session.config = readConfig(result.configOptions)
      } catch (error) {
        // A model this agent does not have leaves it on its own.
        if (isListed || tutorError(error).kind !== 'unknown') throw error
      }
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
          this.release(key, session)
        }
      } catch (error) {
        if (turn.signal.aborted || this.closed) throw error
        const { kind } = tutorError(error)
        if (kind === 'signed-out') this.setStatus({ state: 'signed-out' })
        // Its process may be what failed. Leave it, and the next message resumes the conversation in a new one.
        const held = this.sessions.get(turn.request.notebookId)
        if (kind === 'unknown' && this.kind.isHeavy && held && !held.turn)
          await this.closeSession(turn.request.notebookId, held).catch(() => {})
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
        promptBlocks(this.kind.provider, server, turn.request, fresh ? turn.history : [], previous, turn.dispatch),
        fresh ? turn.persist(session.id) : undefined
      ])
    )
    if (this.sessions.get(turn.request.notebookId) !== session)
      throw new Failure('crashed', 'The tutor exited during capture')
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
      const settled = () => {
        session.settling = undefined
      }
      session.settling = response.then(settled, settled)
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
