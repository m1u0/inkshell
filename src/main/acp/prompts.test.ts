import { expect, it } from 'vitest'
import { systemPrompt } from './prompts'

it('tells Claude to call its own tools, and changes nothing else', () => {
  const antigravity = systemPrompt('socratic', 'antigravity', 'inkshell-canvas-2')
  const claude = systemPrompt('socratic', 'claude', 'inkshell-canvas-2')
  expect(claude).toContain('mcp__inkshell-canvas-2__canvas_*')
  expect(claude).not.toMatch(/call_mcp_tool|ServerName|search_web/)
  expect(claude.replace(/^Tools: .*?\. /m, '')).toBe(antigravity.replace(/^Tools: .*?\. /m, ''))
})
