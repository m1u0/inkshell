import { expect, it } from 'vitest'
import { decidePermission } from './permissions'

const args = { ServerName: 'inkshell-canvas', ToolName: 'canvas_highlight' }
const toolCall = { name: 'call_mcp_tool', args, rawInput: args }
const options = ['allow_always', 'allow_once', 'reject_once'].map((kind) => ({ kind, optionId: kind }))

it('only grants one-time access to named Inkshell tools on active turns', () => {
  expect(decidePermission({ toolCall, options }, true).outcome.optionId).toBe('allow_once')
  expect(decidePermission({ toolCall, options }, false).outcome.optionId).toBe('reject_once')
  expect(decidePermission({ toolCall, options: options.slice(0, 1) }, true).outcome.outcome).toBe('cancelled')
})
it.each([
  { ...toolCall, name: 'run_command', title: 'MCP Tool canvas_highlight' },
  { ...toolCall, args: { ...args, ServerName: 'evil' } },
  { ...toolCall, rawInput: { ...args, ToolName: 'canvas_exec' } },
  { ...toolCall, args: { ...args, ToolName: 'canvas_inspect_extra' } }
])('denies spoofed tool calls', (call) => {
  expect(decidePermission({ toolCall: call, options }, true).outcome.optionId).toBe('reject_once')
})
