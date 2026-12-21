import type { Activity } from '../../shared/types'
import type { CanvasToolName } from './context'

const kinds: Record<CanvasToolName, Activity['kind']> = {
  canvas_inspect: 'inspecting',
  canvas_place: 'drawing',
  canvas_insert_elements: 'drawing',
  canvas_highlight: 'marking',
  canvas_remove: 'erasing'
}

function fields(value: unknown): Record<string, unknown> {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return {}
    }
  }
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function toolKind(name: unknown) {
  if (name === 'search_web' || name === 'WebSearch' || name === 'WebFetch') return 'searching'
  if (typeof name === 'string' && Object.hasOwn(kinds, name)) return kinds[name as CanvasToolName]
}

const thinking: Activity = { kind: 'thinking', about: null }

function tool(kind: Activity['kind'], label: unknown, previous?: Activity): Activity {
  const named = kind === 'drawing' || kind === 'writing-math'
  const about =
    named && typeof label === 'string' && label.trim()
      ? label.trim().slice(0, 200)
      : (previous?.about ?? null)
  return { kind, about }
}

// Reduce ACP and MCP signals for one turn to public facts. Never use a
// thought, free-form title, argument dump or tool result as the card text.
export class TurnActivity {
  current: Activity = { kind: 'starting', about: null }
  private calls = new Map<string, { activity: Activity; received: boolean }>()
  private speaking = false
  private server?: string

  constructor(private emit: (activity: Activity) => void) {}

  private show(next: Activity) {
    if (this.speaking || (this.current.kind === next.kind && this.current.about === next.about)) return
    this.current = next
    this.emit(next)
  }

  starting() {
    this.calls.clear()
    this.show({ kind: 'starting', about: null })
  }

  sent(hasImage: boolean, server: string) {
    this.server = server
    this.show(hasImage ? { kind: 'reading', about: null } : thinking)
  }

  update(update: Record<string, unknown>) {
    if (this.speaking) return
    switch (update.sessionUpdate) {
      case 'agent_message_chunk': {
        const block = fields(update.content)
        if (block.type === 'text' && block.text) this.speaking = true
        return
      }
      case 'agent_thought_chunk':
        if (!this.calls.size) this.show(thinking)
        return
      case 'tool_call':
      case 'tool_call_update':
        this.call(update)
    }
  }

  call(input: unknown) {
    const call = fields(input)
    const id = String(call.toolCallId ?? '')
    if (['completed', 'failed', 'cancelled'].includes(String(call.status))) {
      this.finish(id)
      return
    }
    const previous = this.calls.get(id)
    const args = fields(call.args)
    const raw = fields(call.rawInput)
    const server = args.ServerName ?? raw.ServerName
    if (server && server !== this.server) return
    // Claude Code names every tool in one place, with its server.
    const full = fields(fields(call._meta).claudeCode).toolName
    const [, owner, bare] = /^mcp__(.+?)__(.+)$/.exec(String(full)) ?? []
    if (owner && owner !== this.server) return
    const title = typeof call.title === 'string' ? call.title.replace(/^MCP Tool /, '') : ''
    const kind =
      toolKind(args.ToolName) ??
      toolKind(raw.ToolName) ??
      toolKind(call.name) ??
      toolKind(bare ?? full) ??
      toolKind(title) ??
      previous?.activity.kind
    if (!kind) return
    const label = fields(args.Arguments).label ?? fields(raw.Arguments).label ?? args.label ?? raw.label
    const details = fields(args.Arguments ?? raw.Arguments ?? call.args ?? raw)
    const activity = tool(kind === 'drawing' && details.content ? 'writing-math' : kind, label, previous?.activity)
    this.calls.set(id, { activity, received: previous?.received ?? false })
    this.show(activity)
  }

  // An MCP request can arrive without any ACP announcement. If we already
  // know this call, let its ACP completion close it and fill in any late label.
  mcp(name: unknown, args: unknown) {
    const kind = name === 'canvas_place' && fields(args).content ? 'writing-math' : toolKind(name)
    if (!kind || this.speaking) return
    const label = fields(args).label
    for (const call of this.calls.values()) {
      // Two parallel inspections can have identical arguments. Each
      // announcement corresponds to at most one HTTP request.
      if (call.received) continue
      const current = call.activity
      const writing = kind === 'writing-math' && current.kind === 'drawing'
      if ((!writing && current.kind !== kind) || (current.about && label && current.about !== label)) continue
      call.received = true
      call.activity = tool(kind, label, current)
      this.show(call.activity)
      return
    }
    const id = crypto.randomUUID()
    const next = tool(kind, label)
    this.calls.set(id, { activity: next, received: true })
    this.show(next)
    return () => this.finish(id)
  }

  private finish(id: string) {
    if (this.calls.delete(id)) this.show([...this.calls.values()].at(-1)?.activity ?? thinking)
  }
}
