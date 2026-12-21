import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TurnActivity } from './activity'
import { antigravity, claude, envOf, findCommand, serverOf } from './agent'
import { AcpClient, tutorError, type Config } from './client'
import { decidePermission } from './permissions'
import { Tutor } from './tutor'
import { startServer, type CanvasServer } from '../mcp/server'
import { Sessions } from '../storage/sessions'

/** `claude-agent-acp`, as far as Inkshell relies on it. It works in agent-cwd and is steered by files beside that. */
const fake = `#!/usr/bin/env node
const fs = require('node:fs')
const send = body => console.log(JSON.stringify({ jsonrpc:'2.0', ...body }))
const log = body => fs.appendFileSync('../calls', JSON.stringify(body)+'\\n')
if (process.argv[2]) {
  log({ login: process.argv.slice(2) })
  if (fs.existsSync('../abandoned')) { fs.rmSync('../abandoned'); setInterval(()=>{}, 1000); return }
  fs.rmSync('../signed-out', { force: true })
  process.exit()
}
log({ key: process.env.ANTHROPIC_API_KEY ?? null, attachments: process.env.CLAUDE_CODE_DISABLE_ATTACHMENTS })
const broken = new Set()
let count = 0
const configOptions = [
  {id:'fast',type:'boolean',currentValue:false},
  {id:'model',currentValue:'default',options:[{name:'Default',value:'default'},{name:'Opus 5.6',value:'opus'}]},
  {id:'effort',currentValue:'default',options:[{name:'Default',value:'default'},{name:'Low',value:'low'}]}
]
require('node:readline').createInterface({input:process.stdin}).on('line', line => {
  const {method,id,params} = JSON.parse(line)
  log({ method, id: params?.sessionId, meta: params?._meta, set: params?.configId && [params.configId, params.value] })
  if (method==='initialize') return send({id,result:{protocolVersion:1,agentCapabilities:{
    promptCapabilities:{image:true},mcpCapabilities:{http:true},sessionCapabilities:{resume:{},close:{},...(!fs.existsSync('../old')&&{list:{},delete:{}})},auth:{status:{}}}}})
  if (method==='auth/status') return send({id,result:{state:fs.existsSync('../signed-out')?'unauthenticated':'authenticated'}})
  if (method==='session/new' && fs.existsSync('../outdated')) return send({id,error:{code:-32603,message:'Internal error: The Claude Code that CLAUDE_CODE_EXECUTABLE names (/x) is too old: update it to 2.1.327.'}})
  if (method==='session/new') return send({id,result:{sessionId:'claude-'+ ++count,configOptions}})
  if (method==='session/resume') { broken.delete(params.sessionId); return send({id,result:{configOptions}}) }
  if (method==='session/set_config_option') {
    if (params.value==='retired') return send({id,error:{code:-32602,message:'Invalid params'}})
    configOptions.find(o=>o.id===params.configId).currentValue = params.value==='claude-opus-5-6' ? 'opus' : params.value
    return send({id,result:{configOptions}})
  }
  if (method==='session/list') {
    const all = JSON.parse(fs.existsSync('../stored') ? fs.readFileSync('../stored') : '[]').map(([sessionId, cwd]) => ({sessionId, cwd: cwd || process.cwd()}))
    const at = Number(params.cursor ?? 0)
    return send({id,result:{sessions:all.slice(at,at+2),nextCursor:at+2<all.length?String(at+2):null}})
  }
  if (method==='session/prompt') {
    const text = params.prompt[0].text
    if (text.endsWith('break')) broken.add(params.sessionId)
    if (broken.has(params.sessionId)) return send({id,error:{code:-32603,message:'Internal error'}})
    send({method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Why?'}}}})
    return send({id,result:{stopReason:'end_turn'}})
  }
  if (id != null) send({id,result:{}})
})
`

let root: string
let path: string
let server: CanvasServer
let client: AcpClient
let tutor: Tutor | undefined
const target = { key: 'one', id: null, mode: 'socratic' as const, model: 'default', effort: 'low' }
const turn = (text: string, notebookId = 'one', sessionId: string | null = null) => ({
  ...target,
  activity: new TurnActivity(() => {}),
  request: {
    notebookId,
    turnId: 'turn',
    text,
    pointing: null,
    board: { marks: [], viewport: { x: 0, y: 0, width: 100, height: 100 } }
  },
  history: [],
  sessionId,
  signal: new AbortController().signal,
  persist: async () => {},
  dispatch: vi.fn(async () => ({ ok: false, code: 'notebook-closed', message: 'closed' }) as const),
  text: () => {}
})
type Call = { method?: string; id?: string; meta?: Record<string, any>; set?: string[]; key?: string | null; login?: string[] }
const calls = async (): Promise<Call[]> =>
  (await readFile(join(root, 'calls'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line))
const sessionCalls = async () =>
  (await calls()).filter(({ method }) => /session\/(new|resume|close|prompt)/.test(method ?? '')).map(({ method, id }) => [method!.slice(8), id])

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'inkshell-claude-'))
  path = join(root, 'claude')
  await writeFile(path, fake, { mode: 0o755 })
  vi.stubEnv('INKSHELL_CLAUDE_PATH', path)
  vi.stubEnv('INKSHELL_AGY_PATH', '/nowhere/agy')
  vi.stubEnv('ANTHROPIC_API_KEY', 'sk-private')
  server = await startServer(async () => {
    throw Error()
  })
  client = new AcpClient(claude, root, server, () => target, 2500)
})
afterEach(async () => {
  await Promise.all([client.close(), tutor?.close()])
  tutor = undefined
  await server.close()
  vi.unstubAllEnvs()
  await rm(root, { recursive: true, force: true })
})

it('opens a session that can only draw and search, at the chosen thinking level, without the student’s API key', async () => {
  expect(await client.check()).toEqual({ state: 'ready' })
  const all = await calls()
  expect(all[0]).toEqual({ key: null, attachments: '1' })
  const { meta } = all.find(({ method }) => method === 'session/new')!
  const name = /mcp__(.+?)__canvas_\*/.exec(meta!.systemPrompt)![1]
  expect(meta!.claudeCode.options).toMatchObject({
    tools: ['WebSearch', 'WebFetch'],
    allowedTools: ['WebSearch', 'WebFetch', 'mcp__' + name],
    settingSources: [],
    strictMcpConfig: true,
    title: 'Inkshell'
  })
  expect(all.flatMap(({ set }) => (set ? [set] : []))).toEqual([['effort', 'low']])
})

it('asks once for a model that is listed under another name', async () => {
  await client.close()
  client = new AcpClient(claude, root, server, () => ({ ...target, model: 'claude-opus-5-6' }), 4000)
  const configs: Config[] = []
  client.onConfig = (config) => configs.push(config)
  expect(await client.check()).toEqual({ state: 'ready' })
  await client.warm()
  expect((await calls()).flatMap(({ set }) => (set ? [set] : []))).toEqual([['model', 'claude-opus-5-6'], ['effort', 'low']])
  expect(configs.at(-1)!.find(({ id }) => id === 'model')!.currentValue).toBe('opus')
})

it('still works when a chosen model is no longer offered', async () => {
  await client.close()
  client = new AcpClient(claude, root, server, () => ({ ...target, model: 'retired' }), 4000)
  expect(await client.check()).toEqual({ state: 'ready' })
  expect((await calls()).flatMap(({ set }) => (set ? [set] : []))).toEqual([['model', 'retired'], ['effort', 'low']])
})

it('finds a command that only the login shell knows about', async () => {
  const shell = join(root, 'shell')
  await writeFile(shell, `#!/bin/sh\necho Welcome\nprintf "\\n%s" "/usr/bin:${root}"\n`, { mode: 0o755 })
  vi.stubEnv('SHELL', shell)
  vi.stubEnv('INKSHELL_CLAUDE_PATH', undefined)
  const kind = { ...claude, command: 'only-here' }
  await writeFile(join(root, kind.command), '', { mode: 0o755 })
  expect(await findCommand(kind, false)).toBeUndefined()
  expect(await findCommand(kind)).toBe(join(root, kind.command))
  // Its own Node.js is beside it, and must win over an older one elsewhere.
  expect(envOf(kind, join(root, kind.command)).PATH.split(':')[0]).toBe(root)
})

it('does not keep the app from quitting while the login shell takes its time', async () => {
  const shell = join(root, 'shell')
  await writeFile(shell, '#!/bin/sh\nsleep 30\n', { mode: 0o755 })
  vi.stubEnv('SHELL', shell)
  vi.stubEnv('INKSHELL_CLAUDE_PATH', undefined)
  // It has not asked before.
  vi.resetModules()
  const agent = await import('./agent')
  const looking = agent.findCommand({ ...claude, command: 'nowhere' })
  await new Promise((resolve) => setTimeout(resolve, 100))
  agent.stopAsking()
  expect(await looking).toBeUndefined()
}, 2000)

it('notices before the first message that nobody is signed in, and signs in from the card', async () => {
  await writeFile(join(root, 'signed-out'), '')
  expect(await client.check()).toEqual({ state: 'signed-out' })
  await client.signIn()
  await vi.waitFor(() => expect(client.status).toEqual({ state: 'ready' }), 5000)
  expect((await calls()).find(({ login }) => login)).toEqual({ login: ['auth', 'login'] })
})

it('says when Claude Code has to be updated', async () => {
  await writeFile(join(root, 'outdated'), '')
  expect(await client.check()).toEqual({ state: 'missing', isOld: true })
})

it('can start signing in over after the browser was closed', async () => {
  await writeFile(join(root, 'signed-out'), '')
  await writeFile(join(root, 'abandoned'), '')
  await client.signIn()
  await vi.waitFor(async () => expect((await calls()).filter(({ login }) => login)).toHaveLength(1), 5000)
  expect(client.status).toEqual({ state: 'signing-in' })
  await client.signIn()
  await vi.waitFor(() => expect(client.status).toEqual({ state: 'ready' }), 5000)
})

it('keeps one session open and resumes a notebook on return', async () => {
  await client.run(turn('hi'))
  await client.run(turn('hi', 'two'))
  await client.run(turn('hi', 'one', 'claude-1'))
  expect(await sessionCalls()).toEqual([
    ['new', undefined], ['prompt', 'claude-1'],
    ['close', 'claude-1'], ['new', undefined], ['prompt', 'claude-2'],
    ['close', 'claude-2'], ['resume', 'claude-1'], ['prompt', 'claude-1']
  ])
  // The same instructions and tool names every time, or the model could not read them from its cache.
  expect(new Set((await calls()).flatMap(({ meta }) => (meta ? [JSON.stringify(meta)] : []))).size).toBe(1)
})

it('ends the session of a notebook that finished its reply after another was opened', async () => {
  let open = 'one'
  await client.close()
  client = new AcpClient(claude, root, server, () => ({ ...target, key: open }), 2500)
  await client.check()
  const reply = client.run({ ...turn('wait'), persist: async () => {
    // While the first is being answered, the student opens another.
    open = 'two'
    await client.warm()
  } })
  expect((await reply).text).toBe('Why?')
  await vi.waitFor(async () => expect((await sessionCalls()).at(-1)).toEqual(['close', 'claude-1']))
  expect(await sessionCalls()).toEqual([['new', undefined], ['new', undefined], ['prompt', 'claude-1'], ['close', 'claude-1']])
  // The one in use keeps its session.
  open = 'one'
  await client.run(turn('hi', 'two', 'claude-2'))
  await vi.waitFor(async () => expect((await sessionCalls()).slice(4)).toEqual([['prompt', 'claude-2'], ['close', 'claude-2']]))
})

it('reopens the conversation after its session breaks', async () => {
  await expect(client.run(turn('break'))).rejects.toThrow('Internal error')
  expect((await client.run(turn('again', 'one', 'claude-1'))).text).toBe('Why?')
  expect((await sessionCalls()).slice(-3)).toEqual([['close', 'claude-1'], ['resume', 'claude-1'], ['prompt', 'claude-1']])
})

it('recognises a used-up plan', () => {
  expect(tutorError(new Error('-32003 You’ve hit your session limit')).kind).toBe('limit')
})

it('refuses every tool Claude asks to use', () => {
  const options = [{ kind: 'allow_once', optionId: 'yes' }, { kind: 'reject_once', optionId: 'no' }]
  const toolCall = { toolCallId: '1', title: 'Bash', rawInput: { command: 'ls' }, _meta: { claudeCode: { toolName: 'Bash' } } }
  expect(decidePermission({ toolCall, options }, 'inkshell-canvas-1')).toEqual({ outcome: { outcome: 'selected', optionId: 'no' } })
})

it('shows what Claude is doing, but only on this canvas', () => {
  const seen: unknown[] = []
  const activity = new TurnActivity((next) => seen.push(next))
  activity.sent(false, 'inkshell-canvas-2')
  const call = (toolCallId: string, toolName: string, rawInput = {}) =>
    activity.update({ sessionUpdate: 'tool_call', toolCallId, title: toolName, rawInput, _meta: { claudeCode: { toolName } } })
  call('1', 'mcp__inkshell-canvas-1__canvas_remove')
  call('2', 'mcp__inkshell-canvas-2__canvas_place', { label: 'RC curve', svg: '<svg/>' })
  call('3', 'WebSearch', { query: 'private' })
  call('5', 'WebFetch', { url: 'https://private.example' })
  call('4', 'mcp__inkshell-canvas-2__canvas_place', { label: 'Decay', content: '$e^{-t}$' })
  expect(seen).toEqual([
    { kind: 'thinking', about: null },
    { kind: 'drawing', about: 'RC curve' },
    { kind: 'searching', about: null },
    { kind: 'writing-math', about: 'Decay' }
  ])
})

it('runs the student’s own Claude Code, with nothing else to install', () => {
  vi.stubEnv('INKSHELL_CLAUDE_PATH', undefined)
  const { file, args, env } = serverOf(claude, '/somewhere/claude', [])
  expect([file, ...args]).toEqual([process.execPath, expect.stringMatching(/claude-adapter\.js$/)])
  expect(env).toMatchObject({ ELECTRON_RUN_AS_NODE: '1', CLAUDE_CODE_EXECUTABLE: '/somewhere/claude', ANTHROPIC_API_KEY: undefined })
})

it('asks the student when both are installed, and starts neither before that', async () => {
  vi.stubEnv('INKSHELL_AGY_PATH', path)
  const store = new Sessions(root, async () => {})
  await store.init()
  tutor = new Tutor(root, server, store)
  expect(await tutor.check()).toEqual({ state: 'choose', isInstalled: true })
  await tutor.warm()
  await expect(calls()).rejects.toThrow('ENOENT')
  await tutor.choose('claude')
  expect(tutor.status).toEqual({ state: 'ready', provider: 'claude' })
  expect(tutor.isOpen).toBe(false)
})

it('asks when only the login shell knows about the other one', async () => {
  const shell = join(root, 'shell')
  await writeFile(shell, `#!/bin/sh\nprintf "\\n%s" "${root}"\n`, { mode: 0o755 })
  await writeFile(join(root, 'late-agy'), '', { mode: 0o755 })
  vi.stubEnv('SHELL', shell)
  vi.stubEnv('INKSHELL_AGY_PATH', undefined)
  const { command } = antigravity
  antigravity.command = 'late-agy'
  // The shell was asked a moment ago, in another test.
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60_000 })
  try {
    const store = new Sessions(root, async () => {})
    await store.init()
    tutor = new Tutor(root, server, store)
    await tutor.check()
    await vi.waitFor(() => expect(tutor!.status).toEqual({ state: 'choose', isInstalled: true }), 8000)
    // The one that has started is kept if it is the one.
    await tutor.choose('claude')
    expect(tutor.status).toEqual({ state: 'ready', provider: 'claude' })
    expect((await calls()).filter(({ method }) => method === 'initialize')).toHaveLength(1)
  } finally {
    vi.useRealTimers()
    antigravity.command = command
  }
})

it('uses the tutor that is installed until the student picks one', async () => {
  const store = new Sessions(root, async () => {})
  await store.init()
  tutor = new Tutor(root, server, store)
  expect(await tutor.check()).toEqual({ state: 'ready', provider: 'claude' })
  expect(store.settings.value.provider).toBeUndefined()
  await tutor.choose('antigravity')
  expect(tutor.status).toEqual({ state: 'missing', provider: 'antigravity' })
  // A turn that starts now must not be given the other tutor's conversation.
  await store.setSession(store.current, 'claude-1', 'claude')
  expect(store.lastSession('claude').id).toBe('claude-1')
  expect(store.lastSession('antigravity').id).toBeNull()
})

it('has Claude delete what is left of a deleted notebook, and nothing that is not Inkshell’s', async () => {
  // The agent reports folders as they really are, and the temporary folder is behind a link.
  const folder = await realpath(root)
  const store = new Sessions(folder, (path) => rm(path, { recursive: true }))
  await store.init()
  const kept = store.current
  await store.setSession(kept, 'kept', 'claude')
  const gone = (await store.create()).id
  await store.setSession(gone, 'replaced', 'claude')
  await store.setSession(gone, 'mine-elsewhere', 'claude')
  await store.setSession(gone, 'deleted', 'claude')
  await store.remove(gone)
  await store.emptyTrash()
  await writeFile(join(root, 'stored'), JSON.stringify([['mine'], ['kept'], ['mine-elsewhere', '/Users/student/project'], ['replaced'], ['deleted']]))
  const deleted = async () => (await calls()).filter(({ method }) => method === 'session/delete').map(({ id }) => id)

  tutor = new Tutor(folder, server, store)
  await tutor.check()
  await vi.waitFor(() => expect(store.abandoned('claude')).toEqual([]), 5000)
  expect(await deleted()).toEqual(['replaced', 'deleted'])
  // Quitting is the last chance to do it now.
  await store.remove(kept)
  await store.emptyTrash()
  await tutor.close()
  expect(await deleted()).toEqual(['replaced', 'deleted', 'kept'])
})

it('removes Antigravity’s copy of a deleted notebook on quit, whichever tutor is in use', async () => {
  const store = new Sessions(root, (path) => rm(path, { recursive: true }))
  await store.init()
  await store.settings.update({ provider: 'claude' })
  const conversations = join(root, 'tutor-profile', 'antigravity-cli', 'conversations')
  await mkdir(conversations, { recursive: true })
  const [deleted, kept] = [randomUUID(), randomUUID()]
  for (const id of [deleted, kept]) await writeFile(join(conversations, id + '.db'), '')
  const book = store.current
  await store.setSession(book, deleted, 'antigravity')
  await store.setSession((await store.create()).id, kept, 'antigravity')
  tutor = new Tutor(root, server, store)
  await store.remove(book)
  await store.emptyTrash()
  await tutor.close()
  expect(await readdir(conversations)).toEqual([kept + '.db'])
})

it('ends its process while no window is open, after the reply', async () => {
  const store = new Sessions(root, async () => {})
  await store.init()
  await store.settings.update({ provider: 'claude' })
  tutor = new Tutor(root, server, store)
  await tutor.check()
  const { claude: left } = (tutor as unknown as { clients: { claude: { child?: unknown } } }).clients
  const reply = tutor.run('claude', { ...turn('hi', store.current), persist: async () => void tutor!.pause() })
  expect((await reply).text).toBe('Why?')
  await vi.waitFor(() => expect(left.child).toBeUndefined(), 5000)
  // The menu can still be used.
  await tutor.warm()
  expect(left.child).toBeUndefined()
  // Closed again before it is ready.
  const opening = tutor.open()
  await vi.waitFor(() => expect(left.child).toBeDefined(), 5000)
  await tutor.pause()
  await opening
  await vi.waitFor(() => expect(left.child).toBeUndefined(), 5000)
  // Signing in ends in the browser.
  await tutor.signIn()
  await vi.waitFor(() => expect(tutor!.status.state).toBe('ready'), 5000)
  await vi.waitFor(() => expect(left.child).toBeUndefined(), 5000)
  await tutor.open()
  expect(left.child).toBeDefined()
})

it('closes an old conversation that is still open before deleting it', async () => {
  await client.run(turn('hi'))
  await writeFile(join(root, 'stored'), JSON.stringify([['claude-1', join(root, 'agent-cwd')]]))
  await client.forget(['claude-1'])
  expect((await calls()).slice(-3).map(({ method, id }) => [method, id])).toEqual([
    ['session/list', undefined], ['session/close', 'claude-1'], ['session/delete', 'claude-1']
  ])
})

it('leaves conversations alone when Claude is too old to delete them', async () => {
  await writeFile(join(root, 'old'), '')
  await client.check()
  await client.forget(['any'])
  expect((await calls()).some(({ method }) => /list|delete/.test(method ?? ''))).toBe(false)
})

it('leaves no process behind when the student switches during the first check', async () => {
  const store = new Sessions(root, async () => {})
  await store.init()
  await store.settings.update({ provider: 'claude' })
  tutor = new Tutor(root, server, store)
  const checking = tutor.check()
  const { claude: left } = (tutor as unknown as { clients: { claude: { child?: unknown } } }).clients
  await vi.waitFor(() => expect(left.child).toBeDefined(), 5000)
  await Promise.all([tutor.choose('antigravity'), checking])
  await vi.waitFor(() => expect(left.child).toBeUndefined(), 5000)
})

it('ends a sign-in that is still open when the student switches', async () => {
  await writeFile(join(root, 'signed-out'), '')
  await writeFile(join(root, 'abandoned'), '')
  const store = new Sessions(root, async () => {})
  await store.init()
  await store.settings.update({ provider: 'claude' })
  tutor = new Tutor(root, server, store)
  await tutor.signIn()
  const { claude: left } = (tutor as unknown as { clients: { claude: { login?: ChildProcess } } }).clients
  const login = left.login!
  await vi.waitFor(async () => expect((await calls()).filter(({ login }) => login)).toHaveLength(1), 5000)
  await tutor.choose('antigravity')
  await vi.waitFor(() => expect(login.signalCode).toBe('SIGTERM'), 5000)
  // Its end does not start the tutor that is no longer in use.
  expect(await calls()).toHaveLength(1)
})
