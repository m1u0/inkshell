import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm, writeFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { TurnActivity } from './activity'
import { memorySchema } from './context'
import { antigravity } from './agent'
import { AcpClient, tutorError } from './client'
import type { Tutor } from './tutor'
import { startServer, type CanvasServer } from '../mcp/server'
import { Sessions } from '../storage/sessions'
import { Turns } from '../turns'
import type { Notebook, TutorEvent } from '../../shared/types'

const fake = `#!/usr/bin/env node
const fs = require('node:fs')
const lines = require('node:readline').createInterface({input:process.stdin})
const send = body => console.log(JSON.stringify({ jsonrpc:'2.0', ...body }))
let server, sessionId, turn
const update = (sessionUpdate,text) => send({method:'session/update',params:{sessionId,update:{
  sessionUpdate,content:{type:'text',text}
}}})
const configOptions = [{id:'thought_level',currentValue:'high',options:[{name:'High',value:'high'},{name:'Low',value:'low'}]}]
lines.on('line', async line=>{
  const {method,id,params,result} = JSON.parse(line)
  fs.appendFileSync('calls',JSON.stringify({method,sessionId:params?.sessionId,text:params?.prompt?.[0]?.text,
    server:params?.mcpServers?.[0]?.name,prompt:params?._meta?.antigravity?.systemPrompt?.append})+'\\n')
  if(fs.existsSync('../pause') && fs.readFileSync('../pause','utf8')===method) {
    while(!fs.existsSync('../release')) await new Promise(resolve=>setTimeout(resolve,10))
  }
  if(method==='initialize') return send({id,result:{protocolVersion:1,agentCapabilities:{
    promptCapabilities:{image:true},mcpCapabilities:{http:true},sessionCapabilities:{resume:{}}
  }}})
  if(method==='session/new'||method==='session/resume'){
    if(fs.existsSync('signed-out')) return send({id,error:{code:-32000,message:'Authentication required'}})
    if(params.sessionId==='expired') return send({id,error:{code:-32001,message:'Session not found'}})
    server=params.mcpServers[0]
    sessionId=params.sessionId||'saved'
    return send({id,result:{sessionId,configOptions}})
  }
  if(method==='session/prompt'){
    turn=id
    const text=params.prompt[0].text
    if(text.endsWith('crash')&&!fs.existsSync('once')){
      fs.writeFileSync('once','')
      process.exit(1)
    }
    if(text.endsWith('timeout')) return
    if(text.endsWith('compact')) update('context_compacted','')
    update('agent_thought_chunk','private')
    if(text.endsWith('inspect silently')) return inspect()
    update('agent_message_chunk','First')
    update('agent_message_chunk',' part.')
    update('tool_call','noise')
    const args={ServerName:server.name,ToolName:'canvas_inspect'}
    return send({method:'session/request_permission',id:900,params:{sessionId,
      toolCall:{name:'call_mcp_tool',args,rawInput:args},
      options:[{kind:'allow_once',optionId:'allow'},{kind:'reject_once',optionId:'no'}]}})
  }
  if(id===900){
    if(result.outcome.optionId!=='allow')process.exit(2)
    return inspect()
  }
  async function inspect() {
    await fetch(server.url,{method:'POST',headers:{authorization:server.headers[0].value,
      accept:'application/json, text/event-stream','content-type':'application/json'},
      body:JSON.stringify({jsonrpc:'2.0',id:5,method:'tools/call',
        params:{name:'canvas_inspect',arguments:{scope:'viewport'}}})})
    update('agent_message_chunk','Why?')
    return send({id:turn,result:{stopReason:'end_turn'}})
  }
  if(method==='session/cancel')return send({id:turn,result:{stopReason:'cancelled'}})
  if(method==='session/set_config_option')configOptions[0].currentValue=params.value
  send({id,result:{configOptions}})
})
`

let root: string
let server: CanvasServer
let client: AcpClient
/** Turns only ever sees a tutor, and here there is one kind. */
const asTutor = (only: AcpClient) =>
  ({ settled: async () => 'antigravity', run: (_provider, turn) => only.run(turn), close: () => only.close() }) as Partial<Tutor> as Tutor
const last = () => ({
  key: 'book',
  id: null,
  mode: 'socratic' as const,
  model: 'gemini-4-neon',
  effort: 'low'
})
const calls = () => readFile(join(root, 'agent-cwd', 'calls'), 'utf8')
function turn(text: string): Parameters<AcpClient['run']>[0] {
  return {
    request: {
      turnId: 'turn',
      notebookId: 'book',
      text,
      board: { viewport: { x: 0, y: 0, width: 100, height: 100 }, marks: [] },
      pointing: null
    },
    activity: new TurnActivity(vi.fn()),
    history: [],
    mode: 'socratic',
    model: 'gemini-4-neon',
    effort: 'low',
    sessionId: null,
    signal: new AbortController().signal,
    text: vi.fn(),
    persist: vi.fn(async () => {}),
    dispatch: vi.fn(async () => ({ ok: false as const, code: 'notebook-closed' as const, message: 'closed' }))
  }
}
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'inkshell-acp-'))
  const path = join(root, 'fake.cjs')
  await writeFile(path, fake, { mode: 0o700 })
  vi.stubEnv('INKSHELL_AGY_PATH', path)
  server = await startServer(async () => {
    throw Error()
  })
  client = new AcpClient(antigravity, root, server, last, 2500)
})
afterEach(async () => {
  await client.close()
  server.close()
  vi.unstubAllEnvs()
  await rm(root, { recursive: true, force: true })
})
it('warms a session and keeps only dialogue across a permitted MCP call', async () => {
  expect(await client.check()).toEqual({ state: 'ready' })
  const profile = await readFile(join(root, 'tutor-profile', 'config', 'agents', 'inkshell.md'), 'utf8')
  expect(profile).toContain('tools: [search_web]')
  const request = turn('question')
  const result = await client.run(request)
  expect(result.text).toBe('First part.\n\nWhy?')
  expect(request.text).toHaveBeenLastCalledWith(result.text)
  expect(request.dispatch).toHaveBeenCalledWith({ type: 'capture', area: 'viewport' }, expect.any(AbortSignal))
  expect(request.persist).toHaveBeenCalledWith('saved')
  expect(await calls()).toContain('set_config_option')
  await client.run({ ...turn('next'), mode: 'partner', sessionId: 'saved' })
  expect(await calls()).toContain('session/close')
  expect(await calls()).toContain('session/resume')
})
it('gives each new route its own name in agy, including after a mode change', async () => {
  await client.check()
  const second = turn('next')
  second.request.notebookId = 'other'
  second.sessionId = 'second'
  await client.run(second)
  await client.run({ ...second, mode: 'partner' })
  const log = (await calls())
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  const opens = log.filter((c) => c.server)
  expect(new Set(opens.map((c) => c.server)).size).toBe(3)
  for (const { server, prompt } of opens) expect(prompt).toContain(`ServerName="${server}"`)
  const turns = log.filter((c) => c.method === 'session/prompt')
  expect(turns[0].text).toContain(`ServerName="${opens[1].server}"`)
  expect(turns[1].text).toContain(`ServerName="${opens[2].server}"`)
})
it('refreshes a tutor-only board after compaction and a memory round trip', async () => {
  const { memory } = await client.run(turn('compact'))
  const next = turn('continue')
  next.memory = memorySchema.parse(JSON.parse(JSON.stringify(memory)))
  next.sessionId = memory.sessionId
  next.request.board.marks.push({
    id: 'diagram', kind: 'svg', objectId: 'circuit', author: 'tutor', label: 'RC', changedAt: 0,
    version: 1, color: null, bounds: { x: 10, y: 10, width: 80, height: 80 }
  })
  next.dispatch = async (command) => {
    if (command.type !== 'capture' || typeof command.area === 'string')
      return { ok: false, code: 'failed', message: 'unavailable' }
    return { ok: true, type: 'capture', board: next.request.board,
      image: { area: command.area, width: 304, height: 304, data: new Uint8Array([1]) } }
  }
  const result = await client.run(next)
  expect(await calls()).toContain('Image 1 overview')
  expect(result.memory.age).toBe(0)
  expect(result.memory.marks).toEqual(next.request.board.marks)
})
it('restarts and resumes after a crash', async () => {
  const request = turn('crash')
  expect((await client.run(request)).text).toContain('Why?')
  expect(await calls()).toContain('"method":"session/resume","sessionId":"saved"')
  expect(request.persist).toHaveBeenCalledTimes(1)
})
it('restores live activity on reopen even when only MCP announced the tool', async () => {
  const store = new Sessions(root, async () => {})
  await store.init()
  const notebookId = store.current
  client = new AcpClient(antigravity, root, server, () => store.lastSession('antigravity'), 2500)
  const events: TutorEvent[] = []
  let restored: Notebook['activeTurn'] = null
  const turns = new Turns(
    store,
    asTutor(client),
    async () => {
      restored = turns.withActive(await store.open(notebookId)).activeTurn
      return { ok: false, code: 'notebook-closed', message: 'closed' }
    },
    (event) => events.push(event)
  )
  await turns.send({ ...turn('inspect silently').request, notebookId })
  await vi.waitFor(() => expect(events.at(-1)?.type).toBe('done'), { timeout: 3000 })
  expect(restored).toEqual({
    turnId: 'turn',
    text: '',
    activity: { kind: 'inspecting', about: null }
  })
  expect(events.map((event) => (event.type === 'activity' ? event.activity.kind : event.type))).toEqual([
    'starting',
    'thinking',
    'inspecting',
    'thinking',
    'text',
    'done'
  ])
  expect(JSON.stringify(events)).not.toContain('private')
  await turns.close()
})
it('seeds a new session after a failed resume', async () => {
  await client.run({
    ...turn('continue'),
    sessionId: 'expired',
    history: [{ id: 'old', text: 'prior work', author: 'student', createdAt: 0 }]
  })
  expect(await calls()).toContain('prior work')
})
it('classifies sign-out and missing executables', async () => {
  await client.check()
  await writeFile(join(root, 'agent-cwd', 'signed-out'), '')
  expect(await client.check()).toEqual({ state: 'signed-out' })
  vi.stubEnv('INKSHELL_AGY_PATH', join(root, 'missing'))
  expect(await client.check()).toEqual({ state: 'missing' })
})
it('times out a silent turn', async () => {
  client = new AcpClient(antigravity, root, server, last, 400)
  await expect(client.run(turn('timeout'))).rejects.toMatchObject({ kind: 'timeout' })
})
it('classifies quota and connectivity failures', () => {
  expect(tutorError(Error('429 RESOURCE_EXHAUSTED')).kind).toBe('limit')
  expect(tutorError(Error('network unavailable')).kind).toBe('offline')
})
it('cancels the current turn without losing the session', async () => {
  const controller = new AbortController()
  await client.check()
  const pending = client.run({ ...turn('timeout'), signal: controller.signal })
  await vi.waitFor(async () => expect(await calls()).toContain('session/prompt'))
  controller.abort()
  await expect(pending).rejects.toThrow('cancelled')
  await vi.waitFor(async () => expect(await calls()).toContain('session/cancel'))
  expect((await client.run({ ...turn('retry'), sessionId: 'saved' })).text).toContain('Why?')
})
it('configures Low before ready, then reuses that session without configuration RPCs', async () => {
  await client.check()
  const preflight = await calls()
  expect(preflight).toContain('session/set_config_option')
  const events: string[] = []
  await client.run({ ...turn('warm'), activity: new TurnActivity((value) => events.push(value.kind)) })
  expect(events).toEqual(['thinking'])
  await client.run({ ...turn('second'), sessionId: 'saved' })
  const later = (await calls()).slice(preflight.length)
  expect(later).not.toMatch(/session\/(new|resume|set_config_option)/)
})
it('prepares an existing notebook and shares its resume with a simultaneous send', async () => {
  let selected = { ...last(), id: 'original' }
  client = new AcpClient(antigravity, root, server, () => selected, 2500)
  await client.check()
  expect(await calls()).toContain('"method":"session/resume","sessionId":"original"')
  selected = { ...selected, key: 'second-book', id: 'second' }
  const warm = client.warm()
  const request = turn('next')
  request.request.notebookId = selected.key
  request.sessionId = selected.id
  await Promise.all([warm, client.run(request)])
  expect((await calls()).match(/"method":"session\/resume","sessionId":"second"/g)).toHaveLength(1)
})

it.each([
  'checking',
  'initialize',
  'session/new',
  'session/resume',
  'session/set_config_option',
  'session/cancel'
])('releases the turn immediately during %s and safely reuses the pending setup', async (stage) => {
  const pause = stage === 'checking' ? 'session/new' : stage
  await writeFile(join(root, 'pause'), pause)
  const checking = stage === 'checking' ? client.check() : undefined
  const controller = new AbortController()
  const request = turn('timeout')
  if (stage === 'session/resume') request.sessionId = 'saved'
  const work = client.run({ ...request, signal: controller.signal })
  const beforeAbort = stage === 'session/cancel' ? 'session/prompt' : pause
  await vi.waitFor(async () => expect(await calls()).toContain(beforeAbort))
  controller.abort()
  await expect(work).rejects.toThrow('cancelled')
  if (stage !== 'session/cancel') expect(await calls()).not.toContain('session/prompt')
  const next = client.run({ ...turn('next'), sessionId: request.sessionId })
  await writeFile(join(root, 'release'), '')
  await checking
  expect((await next).text).toContain('Why?')
  expect((await calls()).match(/session\/(new|resume)/g)).toHaveLength(1)
  expect((await calls()).match(/session\/prompt/g)).toHaveLength(stage === 'session/cancel' ? 2 : 1)
})

it.each(['persist', 'capture'])('cancels during %s without sending a late prompt', async (stage) => {
  const controller = new AbortController()
  const request = turn('blocked')
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const blocked = vi.fn(() => gate)
  if (stage === 'persist') request.persist = blocked
  else {
    request.request.pointing = {
      bounds: { x: 1, y: 1, width: 20, height: 20 },
      path: [
        [1, 1],
        [4, 8],
        [20, 1]
      ]
    }
    request.dispatch = async () => {
      await blocked()
      return { ok: false, code: 'notebook-closed', message: 'closed' }
    }
  }
  const work = client.run({ ...request, signal: controller.signal })
  await vi.waitFor(() => expect(blocked).toHaveBeenCalled())
  controller.abort()
  await expect(work).rejects.toThrow('cancelled')
  expect((await client.run(turn('next'))).text).toContain('Why?')
  release()
  expect(await calls()).not.toContain('blocked')
})
it('does not start profile writes for a missing executable', async () => {
  vi.stubEnv('INKSHELL_AGY_PATH', join(root, 'absent'))
  expect(await client.check()).toEqual({ state: 'missing' })
  await client.close()
  expect(await readdir(root)).toEqual(['fake.cjs'])
})
it('waits for a starting child to exit before returning from close', async () => {
  await writeFile(join(root, 'pause'), 'initialize')
  const check = client.check()
  await vi.waitFor(async () => expect(await calls()).toContain('initialize'))
  await client.close()
  expect((await check).state).toBe('broken')
})
it('can be stopped while it is still being decided which tutor to use', async () => {
  const store = new Sessions(root, async () => {})
  await store.init()
  const events: TutorEvent[] = []
  const looking = { ...asTutor(client), settled: () => new Promise(() => {}) } as unknown as Tutor
  const turns = new Turns(store, looking, vi.fn(), (value) => events.push(value))
  await turns.send({ ...turn('pending').request, notebookId: store.current })
  turns.cancel('turn')
  await turns.stopAll()
  expect(events.at(-1)?.type).toBe('cancelled')
})
it('releases the card immediately even if saving the student message is still pending', async () => {
  const store = new Sessions(root, async () => {})
  await store.init()
  const events: TutorEvent[] = []
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const append = store.append.bind(store)
  vi.spyOn(store, 'append').mockImplementationOnce(async (id, message) => {
    await gate
    return append(id, message)
  })
  const turns = new Turns(store, asTutor(client), vi.fn(), (value) => events.push(value))
  const pending = turns.send({ ...turn('pending').request, notebookId: store.current })
  turns.cancel('turn')
  expect(events.map((event) => event.type)).toEqual(['activity', 'cancelled'])
  release()
  await pending
  expect((await store.open()).messages[0]?.text).toBe('pending')
  expect(events).toHaveLength(2)
})
