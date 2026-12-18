import { expect, it } from 'vitest'
import { decidePermission } from './permissions'

const server = 'inkshell-canvas-2'
const args = { ServerName: server, ToolName: 'canvas_highlight' }
const toolCall = { name: 'call_mcp_tool', args, rawInput: args }
const options = ['allow_always', 'allow_once', 'reject_once'].map((kind) => ({ kind, optionId: kind }))

it('only grants one-time access to named Inkshell tools on active turns', () => {
  expect(decidePermission({ toolCall, options }, server).outcome.optionId).toBe('allow_once')
  expect(decidePermission({ toolCall, options }, undefined).outcome.optionId).toBe('reject_once')
  expect(decidePermission({ toolCall, options: options.slice(0, 1) }, server).outcome.outcome).toBe('cancelled')
})
it.each([
  { ...toolCall, name: 'run_command', title: 'MCP Tool canvas_highlight' },
  { ...toolCall, args: { ...args, ServerName: 'inkshell-canvas-1' } },
  { ...toolCall, rawInput: { ...args, ServerName: 'inkshell-canvas-1' } },
  { ...toolCall, rawInput: { ...args, ToolName: 'canvas_exec' } },
  { ...toolCall, args: { ...args, ToolName: 'canvas_inspect_extra' } }
])('denies spoofed tool calls', (call) => {
  expect(decidePermission({ toolCall: call, options }, server).outcome.optionId).toBe('reject_once')
})

it('allows native search on an active turn, without granting arbitrary URLs, files or commands', () => {
  const request = (name: string) => ({ toolCall: { name, args: { Query: 'NIST' } }, options })
  expect(decidePermission(request('search_web'), server).outcome.optionId).toBe('allow_once')
  expect(decidePermission(request('search_web'), undefined).outcome.optionId).toBe('reject_once')
  for (const name of ['read_url_content', 'run_command', 'view_file', 'write_to_file', 'search_web_extra'])
    expect(decidePermission(request(name), server).outcome.optionId).toBe('reject_once')
})

it('allows canvas_place and retires old placement names', () => {
  for (const name of ['canvas_place', 'canvas_insert_math', 'canvas_insert_svg', 'canvas_present_problem']) {
    const input = { ...args, ToolName: name }
    const call = { ...toolCall, args: input, rawInput: input }
    expect(decidePermission({ toolCall: call, options }, server).outcome.optionId)
      .toBe(name === 'canvas_place' ? 'allow_once' : 'reject_once')
  }
})
