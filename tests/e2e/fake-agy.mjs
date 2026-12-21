#!/usr/bin/env node
/**
 * Stands in for `agy` so the tests need no account. It speaks just enough ACP to be given a turn,
 * circles the first thing the student wrote, draws a figure, and answers with what it was told.
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const send = (body) => console.log(JSON.stringify({ jsonrpc: '2.0', ...body }))
const servers = new Map()
const isClaude = !!process.env.FAKE_CLAUDE
const resumed = new Set()
let sessions = 0
/** Claude Code keeps every conversation, until it is told to delete it. */
const kept = '../conversations'
if (isClaude) mkdirSync(kept, { recursive: true })

// agy remembers registrations across session/close. The model uses the
// prompt's name, so a renamed server never receives its calls.
const registrations = new Map()
function register(server, prompt) {
  const configs = registrations.get(server.name) ?? new Map()
  registrations.set(server.name, configs)
  const key = JSON.stringify(server)
  if (!configs.has(key)) configs.set(key, configs.size ? `${server.name}_${configs.size}` : server.name)
  const name = configs.get(key)
  return prompt.includes(isClaude ? `mcp__${name}__canvas_*` : `ServerName="${name}"`) ? server : undefined
}

async function callTool(server, name, args) {
  const response = await fetch(server.url, {
    method: 'POST',
    headers: { authorization: server.headers[0].value, accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
  })
  return (await response.json()).result
}

async function answer(sessionId, prompt) {
  const server = servers.get(sessionId)
  const update = (body) => send({ method: 'session/update', params: { sessionId, update: body } })
  const context = prompt.filter((block) => block.type === 'text').map((block) => block.text).join('\n')
  const images = prompt.filter((block) => block.type === 'image').length
  const reply = (text) => update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } })
  if (context.endsWith('Set problem') || context.endsWith('Next problem')) {
    const first = context.endsWith('Set problem')
    const result = await callTool(server, 'canvas_place', {
      role: 'problem', label: first ? 'RC discharge' : 'Second exercise',
      content: first ? String.raw`## RC discharge

A capacitor with $C = 25\,\mu\mathrm{F}$ starts at **8 V**. At $t=0$ it discharges through a resistor of $R=4\,\mathrm{k}\Omega$. Find the first time the voltage reaches $2\,\mathrm V$.

$$v_C(t) = V_0 e^{-t/(RC)}$$` : 'Find the roots of $x^2+5x+6=0$.',
      svg: first ? '<svg viewBox="0 0 340 142"><g stroke="currentColor" stroke-width="2" fill="none"><path d="M72 66V24H130l6 -9 12 18 12 -18 12 18 12 -18 12 18 6 -9H260V120H72V78M50 66H94M50 78H94"/></g><text x="22" y="78" font-family="Arial" font-size="18">C</text><text x="163" y="58" font-family="Arial" font-size="18">R</text></svg>' : undefined
    })
    if (result.isError) return reply('Problem failed ' + result.content[0].text)
    return reply(first ? 'How many time constants do you expect?' : 'What factors could work?')
  }
  if (context.endsWith('Equation')) {
    const result = await callTool(server, 'canvas_place', { content: String.raw`$$\frac{a^2+b^2}{2}$$` })
    return reply(result.isError ? result.content[0].text : 'Equation ready')
  }
  if (context.endsWith('Which problem')) {
    const active = /^Active problem (.+)$/m.exec(context)
    return reply(active ? 'Now solving ' + JSON.parse(active[1]).label : 'No active problem')
  }
  if (context.includes('[Student]\n[Silent board check]')) {
    const active = /^Active problem (.+)$/m.exec(context)
    const exact = active && JSON.parse(active[1]).content?.includes('25\\,\\mu')
    return reply(`Checked ${images} images${exact ? ' with exact givens' : ''}${/^Circled/m.test(context) ? ' and a loop' : ''}.`)
  }
  if (context.endsWith('At length')) {
    // Slowly enough that the end is not known at the beginning.
    for (const word of 'The charge on the plates has nowhere to go but through the resistor. '.repeat(12).split(/(?<= )/)) {
      reply(word)
      await new Promise((resolve) => setTimeout(resolve, 15))
    }
    return
  }
  if (context.endsWith('Erase selection')) {
    const result = await callTool(server, 'canvas_remove', { objectId: 'selection' })
    const text = result.isError ? 'Nothing erased' : 'Selection erased'
    return update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } })
  }
  if (context.endsWith('Draw fitted group')) {
    const [x, y, width] = /^Viewport \[(.+?)\]/m.exec(context)[1].split(',').map(Number)
    const draw = async (args) => {
      const result = await callTool(server, 'canvas_insert_elements', args)
      if (result.isError) throw Error(result.content[0].text)
      return JSON.parse(result.content[0].text)
    }
    const fitted = await draw({ placement: 'center_viewport', elements: [
      { type: 'rectangle', x: 0, y: 0, width: width * 1.1, height: 120 },
      { type: 'line', x: 20, y: 60, points: [[0, 0], [200, 0]], label: 'voltage' },
      { type: 'text', x: 230, y: 30, text: 'load', fontSize: 20 }
    ] })
    const hidden = await draw({ placement: { x: x + 5, y: y + 2 },
      elements: [{ type: 'rectangle', x: 0, y: 0, width: 20, height: 20 }] })
    const text = `Fitted ${fitted.fullyInView}, under toolbar ${hidden.fullyInView}`
    return update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } })
  }
  const wrote = /^New \[(.+?)\]/m.exec(context)
  if (wrote && server) {
    const [x, y, width, height] = wrote[1].split(',').map(Number)
    await callTool(server, 'canvas_highlight', { target: { x, y, width, height } })
    await callTool(server, 'canvas_place', {
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><path d="M10 70H110M10 70V10" fill="none" stroke="#1e222b" stroke-width="2"/></svg>',
      label: 'axes',
      placement: 'below_work'
    })
  }
  const from = isClaude ? `Claude ${resumed.has(sessionId) ? 'resumed' : 'new'}. ` : ''
  const text = `${from}I was given ${images} image${images === 1 ? '' : 's'}${/^Circled/m.test(context) ? ' and something circled' : ''}. What is $x$?`
  for (const word of text.split(/(?<= )/)) update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: word } })
}

createInterface({ input: process.stdin }).on('line', async (line) => {
  const { id, method, params } = JSON.parse(line)
  if (method === 'initialize') {
    const agentCapabilities = { promptCapabilities: { image: true }, mcpCapabilities: { http: true }, sessionCapabilities: { resume: {}, ...(isClaude && { list: {}, delete: {} }) }, ...(isClaude && { auth: { status: {} } }) }
    return send({ id, result: { protocolVersion: 1, agentCapabilities } })
  }
  if (method === 'auth/status') return send({ id, result: { state: 'authenticated' } })
  if (method === 'session/new' || method === 'session/resume') {
    const sessionId = params.sessionId ?? `fake-${++sessions}`
    if (params.sessionId) resumed.add(sessionId)
    const { systemPrompt } = isClaude ? params._meta : params._meta.antigravity
    servers.set(sessionId, register(params.mcpServers[0], isClaude ? systemPrompt : systemPrompt.append))
    return send({ id, result: { sessionId, configOptions: [] } })
  }
  if (method === 'session/list') return send({ id, result: { sessions: readdirSync(kept).map((sessionId) => ({ sessionId, cwd: params.cwd })) } })
  if (method === 'session/delete') rmSync(`${kept}/${params.sessionId}`)
  if (method === 'session/prompt') {
    if (isClaude) writeFileSync(`${kept}/${params.sessionId}`, '')
    await answer(params.sessionId, params.prompt)
    return send({ id, result: { stopReason: 'end_turn' } })
  }
  if (id !== undefined) send({ id, result: { configOptions: [] } })
})
