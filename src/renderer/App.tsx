import { useCallback, useEffect, useRef, useState } from 'react'
import type { Settings, TutorStatus, ZoomAction } from '../shared/types'
import { useAutosave } from './canvas/autosave'
import { runCommand } from './canvas/bridge'
import type { PenColor, PenWidth } from './canvas/ink'
import { removeElements } from './canvas/lasso'
import type { Loop } from './canvas/pointing'
import { boardOf, pointingAt } from './canvas/snapshot'
import { useStudy } from './canvas/study'
import { boardToScreen } from './canvas/view'
import { zoomBoard } from './canvas/pan'
import { type Board, type Tool, Whiteboard } from './canvas/Whiteboard'
import { CardNote } from './components/CardNote'
import { NotebookMenu } from './components/NotebookMenu'
import { OnboardingSheet } from './components/OnboardingSheet'
import { PenMenu } from './components/PenMenu'
import { SettingsMenu } from './components/SettingsMenu'
import { Thread } from './components/Thread'
import { type Menu, TopRow } from './components/TopRow'
import { type CardHandle, TutorCard } from './components/TutorCard'
import { TROUBLE } from './components/trouble'
import { type Conversation, useConversation } from './conversation'
import { useTextCapture } from './input/capture'
import { useReply } from './input/reply'
import { type Notebooks, useNotebooks } from './notebooks'
import { useSettings } from './settings'

export function App() {
  const leave = useRef(async () => {})
  const notebooks = useNotebooks(useCallback(() => leave.current(), []))
  const status = useTutorStatus()
  const [pen, setPen] = useState<{ color: PenColor; width: PenWidth }>({ color: 'ink', width: 'medium' })
  const [settings, changeSettings] = useSettings()
  const [menu, setMenu] = useState<Menu>(null)
  /** Words not sent yet, by notebook. */
  const drafts = useRef(new Map<string, string>())
  if (!notebooks.open || !settings) return null
  return (
    <Desk
      // A fresh desk for every notebook: its own board, history, conversation and reply.
      key={notebooks.open.id}
      notebooks={notebooks}
      notebook={notebooks.open}
      status={status}
      pen={pen}
      onPen={setPen}
      settings={settings}
      onSettings={changeSettings}
      menu={menu}
      onMenu={setMenu}
      leave={leave}
      drafts={drafts.current}
    />
  )
}

interface DeskProps {
  notebooks: Notebooks
  notebook: NonNullable<Notebooks['open']>
  status: TutorStatus
  pen: { color: PenColor; width: PenWidth }
  onPen(pen: { color: PenColor; width: PenWidth }): void
  settings: Settings
  onSettings(change: Partial<Settings>): void
  menu: Menu
  onMenu(menu: Menu): void
  /** Filled in by the desk: what to do before another notebook opens. */
  leave: { current: () => Promise<void> }
  drafts: Map<string, string>
}

/** One open notebook: the board, the top row and the card. */
function Desk({ notebooks, notebook, status, pen, onPen, settings, onSettings, menu, onMenu, leave, drafts }: DeskProps) {
  const board = useRef<Board | null>(null)
  const card = useRef<CardHandle | null>(null)
  const box = useRef<HTMLTextAreaElement | null>(null)

  const [tool, setTool] = useState<Tool>('pen')
  const [loop, setLoop] = useState<Loop | null>(null)
  const [inking, setInking] = useState(false)
  const [zoom, setZoom] = useState(notebook.scroll.zoom ?? 1)
  const [history, setHistory] = useState({ canUndo: false, canRedo: false })
  const [isExpanded, setExpanded] = useState(false)

  const autosave = useAutosave(notebook, board)
  const penRests = useCallback(() => board.current?.penRests() ?? Promise.resolve(), [])
  const conversation = useConversation(notebook, penRests)

  const study = useStudy(notebook, board, card)
  useEffect(study.refresh, [study.refresh, settings.card, inking])
  const canSend = status.state === 'ready' && !conversation.isBusy
  const canCheck = canSend && (study.unseen || !!loop)

  /** What goes with the student's words: the state of the board, and the circled region. */
  const look = (around: Loop | null) => {
    const { api, activeProblemId } = board.current!
    return { board: { ...boardOf(api), activeProblemId }, pointing: around && pointingAt(around) }
  }

  const lastLoop = useRef<Loop | null>(null)
  const reply = useReply({
    initial: drafts.get(notebook.id) ?? '',
    onDraft: (text) => drafts.set(notebook.id, text),
    canSend, canCheck,
    isInking: () => board.current?.isInking() ?? false,
    onSend: (text) => {
      lastLoop.current = loop ?? (!text ? board.current?.takeRecentLoop() ?? null : null)
      dropLoop()
      card.current!.rest()
      conversation.send(text, look(lastLoop.current))
    },
    onWords: () => onMenu(null),
    onBegin: () => setLoop((now) => now ?? board.current?.takeRecentLoop() ?? null)
  })
  const retry = () => conversation.retry(look(lastLoop.current))

  /** Changes tools. A selection ends with the select tool, unless the student is talking about it. */
  function pick(next: Tool) {
    card.current!.collapse()
    setTool(next)
    setLoop((now) => (now && reply.draft ? { path: now.path } : null))
    onMenu(null)
  }
  /** The loop has done its work. Selecting is a detour, so the pen comes back by itself. */
  function dropLoop() {
    setLoop(null)
    if (tool === 'select') setTool('pen')
  }

  useTextCapture(box)

  useEffect(() => {
    leave.current = autosave.settle
  }, [leave, autosave.settle])

  /** Canvas requests main no longer waits for. */
  const cancelled = useRef(new Set<string>())
  useEffect(() => window.inkshell.canvas.onCancelled((id) => void cancelled.current.add(id)), [])

  useEffect(
    () =>
      window.inkshell.canvas.onRequest(async (request) => {
        if (request.notebookId !== notebook.id || !board.current) {
          return { ok: false, code: 'notebook-closed', message: 'The student has another notebook open, so nothing can be drawn here right now.' }
        }
        try {
          const { api, activeProblemId } = board.current
          const result = await runCommand(api, request, {
            card: () => card.current!.rect(),
            penRests,
            isWanted: () => board.current?.api === api && !cancelled.current.has(request.requestId)
          })
          if (result.ok && result.type === 'capture') result.board.activeProblemId = activeProblemId
          if (result.ok && result.type === 'placed') {
            card.current!.reveal(boardToScreen(result.bounds, api.getAppState()))
          }
          return result
        } catch (reason) {
          console.error(reason)
          return { ok: false, code: 'failed', message: `The board could not do that: ${reason instanceof Error ? reason.message : String(reason)}` }
        } finally {
          cancelled.current.delete(request.requestId)
        }
      }),
    [notebook.id, penRests]
  )

  // ---- The menu bar and the keyboard

  const onBoard = (action: 'undo' | 'redo') => {
    // What was selected may no longer be there, or not in the same place.
    if (loop?.ids) setLoop(null)
    board.current?.[action]()
  }
  // In a name or a half-written reply, undo belongs to the words.
  const isWriting = () => reply.editing || document.activeElement instanceof HTMLInputElement
  const undo = () => (isWriting() ? document.execCommand('undo') : onBoard('undo'))
  const redo = () => (isWriting() ? document.execCommand('redo') : onBoard('redo'))
  const toggleNotebooks = () => {
    notebooks.forgetDeleted()
    onMenu(menu === 'notebooks' ? null : 'notebooks')
  }
  const toggleSettings = () => onMenu(menu === 'settings' ? null : 'settings')
  const create = () => {
    onMenu(null)
    void notebooks.create()
  }
  function toggleConversation() {
    onMenu(null)
    card.current!.toggle()
  }
  const changeZoom = (action: ZoomAction) => {
    if (!board.current || board.current.isInking()) return
    onMenu(null)
    zoomBoard(board.current.api, action)
  }
  const actions = {
    undo, redo, 'toggle-notebooks': toggleNotebooks, 'new-notebook': create,
    pen: () => pick('pen'), eraser: () => pick('eraser'), select: () => pick('select'), pan: () => pick('pan'),
    settings: toggleSettings, conversation: toggleConversation,
    'zoom-in': () => changeZoom('zoom-in'), 'zoom-out': () => changeZoom('zoom-out'), 'zoom-reset': () => changeZoom('zoom-reset')
  }
  const latest = useRef(actions)
  useEffect(() => {
    latest.current = actions
  })
  useEffect(() => window.inkshell.app.onMenu((action) => latest.current[action]()), [])

  const escape = () => {
    if (menu) return onMenu(null)
    if (tool === 'pan') return pick('pen')
    if (loop || tool === 'select') dropLoop()
    reply.hold()
    if (card.current!.collapse() || reply.draft) return
    conversation.cancel()
  }

  const onInking = useCallback(
    (now: boolean) => {
      setInking(now)
      if (!now) return
      onMenu(null)
    },
    [onMenu]
  )
  const { touched } = reply
  useEffect(() => {
    if (inking) touched()
  }, [inking, touched])

  const note = autosave.isFailing ? <UnsavedNote onRetry={() => void autosave.flush().catch(console.error)} /> : noteFor(conversation, status, retry)

  return (
    <div
      className="desk"
      data-expanded={isExpanded}
      onKeyDown={(event) => {
        if (event.key === 'Escape') escape()
        if ((event.key === 'Backspace' || event.key === 'Delete') && loop?.ids && !reply.draft) {
          removeElements(board.current!.api, loop.ids)
          setLoop(null)
        }
      }}
    >
      <Whiteboard
        notebook={notebook}
        tool={tool}
        color={pen.color}
        width={pen.width}
        cursor={settings.cursor}
        loop={loop}
        answering={!!reply.draft}
        onReady={useCallback((ready: Board | null) => void (board.current = ready), [])}
        onInking={onInking}
        onLoop={setLoop}
        onSelectDone={dropLoop}
        onChange={() => {
          autosave.touch()
          study.refresh()
        }}
        zoom={zoom}
        onZoomChange={setZoom}
        onHistoryChange={setHistory}
      />
      <TopRow
        title={notebooks.title}
        tool={tool}
        color={pen.color}
        canUndo={history.canUndo}
        canRedo={history.canRedo}
        isInking={inking}
        zoom={zoom}
        onZoom={changeZoom}
        menu={menu}
        onTitle={toggleNotebooks}
        onTool={(next) => {
          if (next === 'pen' && tool === 'pen') return onMenu(menu === 'pen' ? null : 'pen')
          pick(tool === next ? 'pen' : next)
        }}
        onHistory={onBoard}
        onSettings={toggleSettings}
      >
        {menu === 'pen' && (
          <PenMenu
            {...pen}
            onColor={(color) => {
              onPen({ ...pen, color })
              onMenu(null)
            }}
            onWidth={(width) => {
              onPen({ ...pen, width })
              onMenu(null)
            }}
          />
        )}
        {menu === 'settings' && <SettingsMenu settings={settings} {...pen} onChange={onSettings} />}
        {menu === 'notebooks' && (
          <NotebookMenu
            notebooks={notebooks.list}
            openId={notebook.id}
            deleted={notebooks.deleted}
            onOpen={(id) => {
              onMenu(null)
              void notebooks.openNotebook(id)
            }}
            onCreate={create}
            onRename={(id, title) => void notebooks.rename(id, title)}
            onDelete={(gone) => void notebooks.remove(gone)}
            onRestore={(back) => void notebooks.restore(back)}
          />
        )}
      </TopRow>
      <TutorCard canSend={canSend} canCheck={canCheck} handle={card} box={box} reply={reply} place={settings.card} onPlace={(place) => onSettings({ card: place })} isLong={!note && conversation.isLong} isExpanded={isExpanded} onExpand={setExpanded} isInking={inking} isBusy={conversation.isBusy} onStop={conversation.cancel} menu={menu}>
        <Thread messages={conversation.messages} activity={conversation.activity} note={note} problems={study.problems} active={study.active} onJump={study.go} />
      </TutorCard>
    </div>
  )
}

/** The board is only in memory. Nothing matters more, so this stays on the card until it is solved. */
const UnsavedNote = ({ onRetry }: { onRetry(): void }) => (
  <CardNote actions={[{ label: 'Try again', press: onRetry }]}>
    I can’t save this notebook. Keep it open, and check that your Mac has free space.
  </CardNote>
)

/** What stands between the student and an answer, if anything. */
function noteFor({ error }: Conversation, status: TutorStatus, retry: () => void) {
  if (status.state !== 'ready' && status.state !== 'checking') return <OnboardingSheet status={status} />
  return (
    error && (
      <CardNote actions={[{ label: 'Try again', press: retry }]}>
        {TROUBLE[error]}
      </CardNote>
    )
  )
}

function useTutorStatus(): TutorStatus {
  const { tutor } = window.inkshell
  const [status, setStatus] = useState<TutorStatus>({ state: 'checking', provider: 'antigravity' })
  useEffect(() => {
    const stop = tutor.onStatus(setStatus)
    void tutor.status().then(setStatus)
    return stop
  }, [tutor])
  // Coming back from installing or signing in should be enough.
  const waiting = status.state === 'choose' || status.state === 'missing' || status.state === 'broken' || status.state === 'signed-out'
  useEffect(() => {
    if (!waiting) return
    const check = () => void tutor.recheck()
    window.addEventListener('focus', check)
    return () => window.removeEventListener('focus', check)
  }, [waiting, tutor])
  return status
}
