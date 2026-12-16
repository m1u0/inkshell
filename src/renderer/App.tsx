import { useCallback, useEffect, useRef, useState } from 'react'
import type { Rect, Settings, TutorStatus } from '../shared/types'
import { useAutosave } from './canvas/autosave'
import { runCommand } from './canvas/bridge'
import { crowding } from './canvas/crowding'
import type { PenColor, PenWidth } from './canvas/ink'
import { removeElements } from './canvas/lasso'
import type { Loop } from './canvas/pointing'
import { boardOf, pointingAt, viewportOf } from './canvas/snapshot'
import { type Board, type Tool, Whiteboard } from './canvas/Whiteboard'
import { ActivityLine } from './components/ActivityLine'
import { CardNote } from './components/CardNote'
import { MessageText } from './components/MessageText'
import { NotebookMenu } from './components/NotebookMenu'
import { OnboardingSheet } from './components/OnboardingSheet'
import { PenMenu } from './components/PenMenu'
import { SettingsMenu } from './components/SettingsMenu'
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
  const [canUndo, setCanUndo] = useState(false)

  const autosave = useAutosave(notebook, board)
  const penRests = useCallback(() => board.current?.penRests() ?? Promise.resolve(), [])
  const conversation = useConversation(notebook, penRests)

  /** What goes with the student's words: the state of the board, and the circled region. */
  const look = (around: Loop | null) => ({ board: boardOf(board.current!.api), pointing: around && pointingAt(around) })

  const lastLoop = useRef<Loop | null>(null)
  const reply = useReply({
    initial: drafts.get(notebook.id) ?? '',
    onDraft: (text) => drafts.set(notebook.id, text),
    canSend: status.state === 'ready' && !conversation.isBusy,
    isInking: () => board.current?.isInking() ?? false,
    onSend: (text) => {
      lastLoop.current = loop
      dropLoop()
      conversation.send(text, look(loop))
    },
    onWords: () => {
      conversation.back(-Infinity)
      onMenu(null)
    },
    onBegin: () => setLoop((now) => now ?? board.current?.takeRecentLoop() ?? null)
  })
  const retry = () => conversation.retry(look(lastLoop.current))

  /** Changes tools. A selection ends with the select tool, unless the student is talking about it. */
  function pick(next: Tool) {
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
          const { api } = board.current
          const result = await runCommand(api, request, {
            card: () => card.current?.rect() ?? null,
            penRests,
            isWanted: () => !cancelled.current.has(request.requestId)
          })
          if (result.ok && result.type === 'placed') {
            const { x, y } = viewportOf(api)
            card.current?.uncover({ ...result.bounds, x: result.bounds.x - x, y: result.bounds.y - y })
          }
          return result
        } catch (reason) {
          console.error(reason)
          return { ok: false, code: 'failed', message: `The board could not do that: ${reason instanceof Error ? reason.message : String(reason)}` }
        }
      }),
    [notebook.id, penRests]
  )

  // ---- The menu bar and the keyboard

  const onBoard = (step: () => void) => {
    // What was selected may no longer be there, or not in the same place.
    if (loop?.ids) setLoop(null)
    step()
  }
  // In a name or a half-written reply, undo belongs to the words.
  const isWriting = () => !!reply.draft || document.activeElement instanceof HTMLInputElement
  const undo = () => (isWriting() ? document.execCommand('undo') : onBoard(() => board.current?.undo()))
  const redo = () => (isWriting() ? document.execCommand('redo') : onBoard(() => board.current?.redo()))
  const toggleNotebooks = () => {
    notebooks.forgetDeleted()
    onMenu(menu === 'notebooks' ? null : 'notebooks')
  }
  const toggleSettings = () => onMenu(menu === 'settings' ? null : 'settings')
  const create = () => {
    onMenu(null)
    void notebooks.create()
  }
  const actions = { undo, redo, 'toggle-notebooks': toggleNotebooks, 'new-notebook': create, pen: () => pick('pen'), select: () => pick('select'), eraser: () => pick('eraser'), settings: toggleSettings }
  const latest = useRef(actions)
  useEffect(() => {
    latest.current = actions
  })
  useEffect(() => window.inkshell.app.onMenu((action) => latest.current[action]()), [])

  const escape = () => {
    if (menu) return onMenu(null)
    if (loop || tool === 'select') dropLoop()
    reply.hold()
    if (conversation.isPast) conversation.back(-Infinity)
    else if (!reply.draft) conversation.cancel()
  }

  const onInking = useCallback(
    (now: boolean) => {
      setInking(now)
      if (!now) return
      onMenu(null)
    },
    [onMenu]
  )
  const restart = reply.restart
  useEffect(() => {
    if (inking) restart()
  }, [inking, restart])

  const crowd = useCallback(() => {
    const api = board.current?.api
    if (!api) return () => 0
    const { x, y } = viewportOf(api)
    const cost = crowding(api.getSceneElements())
    return (area: Rect) => cost({ ...area, x: area.x + x, y: area.y + y })
  }, [])

  const { content, hasAction } = autosave.isFailing
    ? { content: <UnsavedNote onRetry={() => void autosave.flush().catch(console.error)} />, hasAction: true }
    : whatToShow(conversation, status, retry)

  return (
    <div
      className="desk"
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
        onChange={autosave.touch}
        onCanUndo={setCanUndo}
      />
      <TopRow
        title={notebooks.title}
        tool={tool}
        color={pen.color}
        canUndo={canUndo}
        isInking={inking}
        menu={menu}
        onTitle={toggleNotebooks}
        onPen={() => {
          if (tool === 'pen') return onMenu(menu === 'pen' ? null : 'pen')
          pick('pen')
        }}
        onSelect={() => pick(tool === 'select' ? 'pen' : 'select')}
        onEraser={() => pick(tool === 'eraser' ? 'pen' : 'eraser')}
        onUndo={undo}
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
      <TutorCard
        handle={card}
        box={box}
        messageKey={conversation.shown.id}
        isPast={conversation.isPast}
        reply={reply}
        hasAction={hasAction}
        isInking={inking}
        menu={menu}
        crowd={crowd}
        onBack={conversation.back}
        isOldest={conversation.isOldest}
        onForget={() => conversation.back(-Infinity)}
      >
        {content}
      </TutorCard>
    </div>
  )
}

/** The board is only in memory. Nothing matters more, so this takes the card until it is solved. */
const UnsavedNote = ({ onRetry }: { onRetry(): void }) => (
  <CardNote action="Try again" onAction={onRetry}>
    I can’t save this notebook. Keep it open, and check that your Mac has free space.
  </CardNote>
)

/** The card shows one thing: what stands in the way, or else the last message. */
function whatToShow(conversation: Conversation, status: TutorStatus, retry: () => void) {
  const { shown, isPast, activity, error } = conversation
  if (!isPast && status.state !== 'ready' && status.state !== 'checking') {
    return { content: <OnboardingSheet status={status} />, hasAction: status.state !== 'signing-in' }
  }
  if (!isPast && error) {
    return {
      content: (
        <CardNote action="Try again" onAction={retry}>
          {TROUBLE[error]}
        </CardNote>
      ),
      hasAction: true
    }
  }
  return {
    content:
      shown.author === 'tutor' ? (
        <MessageText text={shown.text} />
      ) : (
        <>
          <p className="said">{shown.text}</p>
          {activity && !isPast && <ActivityLine activity={activity} />}
        </>
      ),
    hasAction: false
  }
}

function useTutorStatus(): TutorStatus {
  const { tutor } = window.inkshell
  const [status, setStatus] = useState<TutorStatus>({ state: 'checking' })
  useEffect(() => {
    const stop = tutor.onStatus(setStatus)
    void tutor.status().then(setStatus)
    return stop
  }, [tutor])
  // Coming back from installing or signing in should be enough.
  const waiting = status.state === 'missing' || status.state === 'broken' || status.state === 'signed-out'
  useEffect(() => {
    if (!waiting) return
    const check = () => void tutor.recheck()
    window.addEventListener('focus', check)
    return () => window.removeEventListener('focus', check)
  }, [waiting, tutor])
  return status
}
