import { expect, it } from 'vitest'
import type { Activity } from '../../shared/types'
import { TurnActivity } from './activity'

function watch() {
  const events: Activity[] = []
  const tracker = new TurnActivity((value) => events.push(value))
  return { tracker, events }
}

const server = 'inkshell-canvas-2'
const call = {
  sessionUpdate: 'tool_call',
  toolCallId: 'first',
  name: 'call_mcp_tool',
  args: { ServerName: server, ToolName: 'canvas_place' },
  status: 'in_progress'
}

it('emits changes only, never private text, and stops on the first visible chunk', () => {
  const { tracker, events } = watch()
  expect(tracker.current).toEqual({ kind: 'starting', about: null })
  tracker.sent(true, server)
  const thought = { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'private answer' } }
  tracker.update(thought)
  tracker.update(thought)
  tracker.update({ ...call, title: 'private title', content: thought.content })
  tracker.call({ ...call, status: 'pending' })
  tracker.update({
    sessionUpdate: 'tool_call_update',
    toolCallId: 'first',
    rawInput: { Arguments: { label: 'Series RC' } }
  })
  tracker.update({ ...call, sessionUpdate: 'tool_call_update' })
  tracker.mcp('canvas_place', { label: 'Series RC' })
  tracker.update({ sessionUpdate: 'tool_call_update', toolCallId: 'first', status: 'completed' })
  tracker.update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Reply' } })
  tracker.update(call)
  tracker.mcp('canvas_inspect', {})
  expect(events).toEqual([
    { kind: 'reading', about: null },
    { kind: 'thinking', about: null },
    { kind: 'drawing', about: null },
    { kind: 'drawing', about: 'Series RC' },
    { kind: 'thinking', about: null }
  ])
})

it('accepts a pending tool name before the arguments, then a label on MCP arrival', () => {
  const { tracker, events } = watch()
  tracker.sent(false, server)
  tracker.update({ ...call, args: {}, status: 'pending', title: 'MCP Tool canvas_insert_elements' })
  tracker.mcp('canvas_insert_elements', { label: 'Gain stages' })
  tracker.update({ ...call, status: 'failed' })
  expect(events).toEqual([
    { kind: 'thinking', about: null },
    { kind: 'drawing', about: null },
    { kind: 'drawing', about: 'Gain stages' },
    { kind: 'thinking', about: null }
  ])
})

it.each([
  ['canvas_inspect', 'inspecting'],
  ['canvas_insert_elements', 'drawing'],
  ['canvas_place', 'drawing'],
  ['canvas_highlight', 'marking'],
  ['canvas_remove', 'erasing']
])('tracks %s when only MCP reports it', (name, kind) => {
  const { tracker, events } = watch()
  tracker.sent(false, server)
  const done = tracker.mcp(name, {})
  expect(tracker.current).toEqual({ kind, about: null })
  done?.()
  expect(events.map((e) => e.kind)).toEqual(['thinking', kind, 'thinking'])
})

it('waits for both identical MCP calls to finish without repeating the same activity', () => {
  const { tracker, events } = watch()
  const first = tracker.mcp('canvas_inspect', {})
  const second = tracker.mcp('canvas_inspect', {})
  first?.()
  expect(tracker.current.kind).toBe('inspecting')
  second?.()
  expect(events.map((event) => event.kind)).toEqual(['inspecting', 'thinking'])
})

it('ignores unknown tools and handles overlapping calls and a process restart', () => {
  const { tracker, events } = watch()
  tracker.sent(false, server)
  tracker.call({ ...call, args: { ServerName: 'inkshell-canvas-1', ToolName: 'canvas_place' } })
  tracker.call({ ...call, args: { ToolName: 'canvas_unknown' } })
  expect(tracker.current.kind).toBe('thinking')
  tracker.call(call)
  tracker.call({ ...call, toolCallId: 'second', args: { ToolName: 'canvas_inspect' } })
  tracker.call({ ...call, status: 'completed' })
  expect(tracker.current.kind).toBe('inspecting')
  tracker.starting()
  tracker.sent(true, server)
  expect(events.map((e) => e.kind)).toEqual(['thinking', 'drawing', 'inspecting', 'starting', 'reading'])
})

it('shows web search activity without exposing the query', () => {
  const { tracker, events } = watch()
  tracker.sent(false, server)
  tracker.update({ sessionUpdate: 'tool_call', name: 'search_web', title: 'private query', toolCallId: 's', status: 'in_progress' })
  expect(tracker.current).toEqual({ kind: 'searching', about: null })
  tracker.update({ sessionUpdate: 'tool_call_update', toolCallId: 's', status: 'completed' })
  expect(events.map(event => event.kind)).toEqual(['thinking', 'searching', 'thinking'])
})

it('recognizes writing when Markdown arrives after the tool announcement', () => {
  const { tracker } = watch()
  tracker.sent(false, server)
  tracker.call(call)
  tracker.mcp('canvas_place', { content: 'Private draft', label: 'Capacitors' })
  expect(tracker.current).toEqual({ kind: 'writing-math', about: 'Capacitors' })
  tracker.call({ ...call, status: 'completed' })
  expect(tracker.current.kind).toBe('thinking')
})
