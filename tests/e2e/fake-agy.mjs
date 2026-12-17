#!/usr/bin/env node
/**
 * Stands in for `agy` so the tests need no account. It speaks just enough ACP to be given a turn,
 * circles the first thing the student wrote, draws a figure, and answers with what it was told.
 */
import { createInterface } from 'node:readline'

const send = (body) => console.log(JSON.stringify({ jsonrpc: '2.0', ...body }))
const servers = new Map()
let sessions = 0

// agy remembers registrations across session/close. The model uses the
// prompt's name, so a renamed server never receives its calls.
const registrations = new Map()
function register(server, prompt) {
  const configs = registrations.get(server.name) ?? new Map()
  registrations.set(server.name, configs)
  const key = JSON.stringify(server)
  if (!configs.has(key)) configs.set(key, configs.size ? `${server.name}_${configs.size}` : server.name)
  const name = configs.get(key)
  return prompt.includes(`ServerName="${name}"`) ? server : undefined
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
  const wrote = /^New \[(.+?)\]/m.exec(context)
  if (wrote && server) {
    const [x, y, width, height] = wrote[1].split(',').map(Number)
    await callTool(server, 'canvas_highlight', { target: { x, y, width, height } })
    await callTool(server, 'canvas_insert_svg', {
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><path d="M10 70H110M10 70V10" fill="none" stroke="#1e222b" stroke-width="2"/></svg>',
      label: 'axes',
      placement: 'below_work'
    })
  }
  const text = `I was given ${images} image${images === 1 ? '' : 's'}${/^Circled/m.test(context) ? ' and something circled' : ''}. What is $x$?`
  for (const word of text.split(/(?<= )/)) update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: word } })
}

createInterface({ input: process.stdin }).on('line', async (line) => {
  const { id, method, params } = JSON.parse(line)
  if (method === 'initialize') {
    const agentCapabilities = { promptCapabilities: { image: true }, mcpCapabilities: { http: true }, sessionCapabilities: { resume: {} } }
    return send({ id, result: { protocolVersion: 1, agentCapabilities } })
  }
  if (method === 'session/new' || method === 'session/resume') {
    const sessionId = params.sessionId ?? `fake-${++sessions}`
    servers.set(sessionId, register(params.mcpServers[0], params._meta.antigravity.systemPrompt.append))
    return send({ id, result: { sessionId, configOptions: [] } })
  }
  if (method === 'session/prompt') {
    await answer(params.sessionId, params.prompt)
    return send({ id, result: { stopReason: 'end_turn' } })
  }
  if (id !== undefined) send({ id, result: { configOptions: [] } })
})
