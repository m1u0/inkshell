import type { Activity, CanvasRequest, CanvasResult, InkshellApi, Message, Notebook, NotebookSummary, Settings, TutorErrorKind, TutorEvent, TutorState, TutorStatus } from '../../shared/types'
import { notebooks as fixtures, REPLIES } from './fixture'

/**
 * A stand-in for main and the tutor, for working on the interface in a plain browser.
 * ?notebook=rc|long|eig|four|blank  ?status=choose|none|missing|signed-out|signing-in|broken  ?provider=claude  ?fail=offline|limit|…  ?delay=ms
 */
const query = new URLSearchParams(location.search)
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function emitter<T>() {
  const listeners = new Set<(value: T) => void>()
  return {
    emit: (value: T) => listeners.forEach((listener) => listener(value)),
    on: (listener: (value: T) => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    }
  }
}

export function installMock(): void {
  const books = new Map<string, Notebook>(fixtures().map((notebook) => [notebook.id, notebook]))
  const removed = new Map<string, Notebook>()
  const changed = emitter<NotebookSummary[]>()
  const statuses = emitter<TutorStatus>()
  const events = emitter<TutorEvent>()
  let draw: ((request: CanvasRequest) => Promise<CanvasResult>) | null = null
  let turns = 0
  let settings: Settings = { theme: 'system', cursor: 'dot', card: null }
  let cancelled = ''

  const provider = query.get('provider') === 'claude' ? 'claude' : 'antigravity'
  let status = { provider, state: query.get('status') ?? 'ready', detail: 'agy 1.2.0 is older than 1.5' } as TutorStatus
  if (query.get('status') === 'choose' || query.get('status') === 'none') status = { state: 'choose', isInstalled: query.get('status') === 'choose' }
  const setStatus = (next: TutorState) => statuses.emit((status = { ...next, provider }))

  const list = () => [...books.values()].sort((a, b) => b.updatedAt - a.updatedAt).map(({ scene: _, scroll: __, messages: ___, activeTurn: ____, ...summary }) => summary)
  const tell = () => changed.emit(list())
  const blank = (): Notebook => ({
    id: crypto.randomUUID(), title: 'New notebook', named: false, createdAt: Date.now(), updatedAt: Date.now(), preview: null, scene: null, scroll: { x: 0, y: 0 }, messages: [], activeTurn: null
  })
  const find = (id: string) => {
    const notebook = books.get(id)
    if (!notebook) throw new Error(`No notebook ${id}`)
    return notebook
  }

  const api: InkshellApi = {
    notebooks: {
      list: async () => list(),
      open: async (id) => structuredClone(find(id)),
      openLast: async () => {
        const wanted = query.get('notebook')
        const found = wanted === 'blank' ? null : [...books.values()].find((notebook) => notebook.messages[0]?.id.startsWith(wanted ?? 'rc'))
        if (found) return structuredClone(found)
        const fresh = blank()
        books.set(fresh.id, fresh)
        return structuredClone(fresh)
      },
      create: async () => {
        const fresh = blank()
        books.set(fresh.id, fresh)
        tell()
        return structuredClone(fresh)
      },
      rename: async ({ notebookId, title }) => {
        const notebook = Object.assign(find(notebookId), { title, named: true })
        tell()
        return notebook
      },
      save: async ({ notebookId, ...saved }) => {
        Object.assign(find(notebookId), structuredClone(saved), { updatedAt: Date.now() })
        tell()
      },
      remove: async (id) => {
        removed.set(id, find(id))
        books.delete(id)
        if (!books.size) await api.notebooks.create()
        tell()
      },
      restore: async (id) => {
        books.set(id, removed.get(id)!)
        tell()
        return find(id)
      },
      onChanged: changed.on
    },
    tutor: {
      status: async () => status,
      recheck: async () => (setStatus({ state: 'ready' }), status),
      signIn: async () => {
        setStatus({ state: 'signing-in' })
        await wait(2500)
        setStatus({ state: 'ready' })
      },
      choose: async () => setStatus({ state: 'ready' }),
      copyInstall: async () => {},
      onStatus: statuses.on,
      send: async (request) => {
        const { turnId, notebookId, text } = request
        const notebook = find(notebookId)
        if (!notebook.messages.some((message) => message.id === turnId)) {
          notebook.messages.push({ id: turnId, author: 'student', text, createdAt: Date.now() })
        }
        if (!notebook.named && text) Object.assign(notebook, { title: text.split(/\s+/).slice(0, 6).join(' '), named: true })
        tell()
        notebook.seenInk = Object.fromEntries(request.board.marks.filter(m => m.kind === 'ink').map(m => [m.id, m.version]))
        void answer(notebook, turnId)
      },
      cancel: async (turnId) => {
        cancelled = turnId
        const notebookId = [...books.values()].find((notebook) => notebook.messages.some((message) => message.id === turnId))!.id
        events.emit({ type: 'cancelled', notebookId, turnId, message: null })
      },
      onEvent: events.on
    },
    canvas: { onCancelled: () => () => {}, onRequest: (handler) => ((draw = handler), () => void (draw = null)) },
    settings: {
      get: async () => settings,
      set: async (change) => void (settings = { ...settings, ...change })
    },
    app: { onMenu: () => () => {}, onFlush: () => () => {} }
  }

  async function answer(notebook: Notebook, turnId: string) {
    const at = { notebookId: notebook.id, turnId }
    const delay = Number(query.get('delay') ?? 1200)
    const doing = (kind: Activity['kind'], about: string | null = null) => events.emit({ type: 'activity', ...at, activity: { kind, about } })
    doing('reading')
    await wait(delay / 2)
    doing('thinking')
    await wait(delay / 2)
    const fail = query.get('fail') as TutorErrorKind | null
    if (fail && turns++ === 0) return events.emit({ type: 'error', ...at, error: fail })
    const reply = REPLIES[turns++ % REPLIES.length]!
    for (const command of reply.draw) {
      doing(command.type === 'highlight' ? 'marking' : 'drawing', 'label' in command ? command.label : null)
      await wait(delay)
      await draw?.({ requestId: crypto.randomUUID(), ...at, command })
    }
    const chunks = reply.text.match(/[\s\S]{1,40}/g) ?? []
    for (let i = 1; i <= chunks.length; i++) {
      if (cancelled === turnId) return
      events.emit({ type: 'text', ...at, text: chunks.slice(0, i).join('') })
      await wait(60)
    }
    const message: Message = { id: crypto.randomUUID(), author: 'tutor', text: reply.text, createdAt: Date.now() }
    notebook.messages.push(message)
    events.emit({ type: 'done', ...at, message, seenInk: notebook.seenInk })
  }

  window.inkshell = api
}
