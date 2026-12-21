/**
 * The typed contract between main and renderer. The preload script exposes `InkshellApi` as
 * `window.inkshell`. Types only: no logic, and nothing imported from main or renderer.
 */
import type { z } from 'zod'
import type * as s from './schemas'

export type BoardRun = z.infer<typeof s.runSchema>
export type BoardRole = z.infer<typeof s.roleSchema>
export type Point = z.infer<typeof s.pointSchema>
export type Rect = z.infer<typeof s.rectSchema>
export type Png = z.infer<typeof s.pngSchema>
export type BoardMark = z.infer<typeof s.boardMarkSchema>
export type BoardState = z.infer<typeof s.boardStateSchema>
export type Pointing = z.infer<typeof s.pointingSchema>
export type Placement = z.infer<typeof s.placementSchema>
export type ElementSkeleton = z.infer<typeof s.elementSkeletonSchema>
export type Scene = z.infer<typeof s.sceneSchema>
export type NotebookPreview = z.infer<typeof s.previewSchema>
export type SaveNotebook = z.infer<typeof s.saveNotebookSchema>
export type RenameNotebook = z.infer<typeof s.renameNotebookSchema>
export type TurnRequest = z.infer<typeof s.turnRequestSchema>
export type CanvasCommand = z.infer<typeof s.canvasCommandSchema>
export type CanvasResult = z.infer<typeof s.canvasResultSchema>
export type Settings = z.infer<typeof s.settingsSchema>
export type CardPlace = NonNullable<Settings['card']>

/** Stored on every element the tutor creates, as `customData.inkshell`. Anything without it is the student's. */
export interface TutorMark {
  author: 'tutor'
  objectId: string
  role?: BoardRole
  kind: 'math' | 'svg' | 'content' | 'elements' | 'highlight'
  turnId: string
  attemptId?: string
  label: string | null
  source: string | null
  createdAt: number
}

// ---- Notebooks

export interface NotebookSummary {
  id: string
  title: string
  /** False until the student's first words, or a rename, give it a name. */
  named: boolean
  createdAt: number
  /** Last time the board or conversation changed. The list is sorted by this, newest first. */
  updatedAt: number
  preview: NotebookPreview | null
}

export interface Message {
  id: string
  author: 'student' | 'tutor'
  /** Problems placed during this reply. Resolved against the live scene after undo or a move. */
  problems?: string[]
  /** Markdown with $…$ and $$…$$ math for the tutor; plain text for the student. */
  text: string
  createdAt: number
}

export interface Notebook extends NotebookSummary {
  /** The .excalidraw file as text. Null for a notebook nobody has drawn in yet. */
  scene: string | null
  scroll: SaveNotebook['scroll']
  messages: Message[]
  /** Versions actually seen by the tutor, keyed by stroke ID. */
  seenInk?: Record<string, number>
  /** A turn still running in the background, when a notebook is reopened before its reply finished. */
  activeTurn: { turnId: string; text: string; activity: Activity } | null
}

// ---- Tutor

/** The program on this Mac that runs the tutor. */
export type Provider = z.infer<typeof s.providerSchema>

/** Whether the tutor can be reached at all. Drives the setup card. */
export type TutorState =
  | { state: 'checking' }
  | { state: 'ready' }
  /** Its command is not installed, or is older than Inkshell can use. */
  | { state: 'missing'; isOld?: boolean }
  /** Installed, but it failed to start. `detail` is a short technical reason. */
  | { state: 'broken'; detail: string }
  | { state: 'signed-out' }
  /** The browser is open for sign-in. */
  | { state: 'signing-in' }
export type TutorStatus =
  | (TutorState & { provider: Provider })
  /** The student has not picked one, and it is not for the app to say: both are installed, or neither is. */
  | { state: 'choose'; isInstalled: boolean }

export type TutorErrorKind =
  | 'offline'
  /** Out of quota. */
  | 'limit'
  | 'signed-out'
  /** The process went away and a restart did not help. */
  | 'crashed'
  /** Nothing arrived for too long. */
  | 'timeout'
  | 'unknown'

/** What the tutor is doing before its reply begins. Facts only: the renderer chooses the words. */
export interface Activity {
  kind:
    /** Connecting: the tutor has not been given the message yet. */
    | 'starting'
    /** It has been given images of the board and has produced nothing yet. */
    | 'reading'
    | 'thinking'
    /** The tools, from the moment each call begins. */
    | 'inspecting'
    | 'searching'
    | 'writing-math'
    | 'drawing'
    | 'marking'
    | 'erasing'
  /** The label of the thing being drawn, once known. Never the model's private reasoning, which could give the answer away. */
  about: string | null
}

export type TutorEvent = { notebookId: string; turnId: string } & (
  /** The whole reply so far, not a delta. */
  | { type: 'text'; text: string }
  /** Sent whenever it changes, until the reply begins. */
  | { type: 'activity'; activity: Activity }
  /** The reply is complete and saved. */
  | { type: 'done'; message: Message; seenInk?: Record<string, number> }
  /** The turn was cancelled. Any text so far was saved as `message`. */
  | { type: 'cancelled'; message: Message | null }
  /** The student's message is saved; retry by sending the same turnId. */
  | { type: 'error'; error: TutorErrorKind }
)

// ---- Canvas and menu

/** Main → renderer. Exactly one reply with the same requestId answers it. */
export interface CanvasRequest {
  requestId: string
  notebookId: string
  /** The turn the tool call belongs to; null for work main does itself, such as exporting a PNG. */
  turnId: string | null
  command: CanvasCommand
}

/** Menu bar items the renderer carries out. Mode, model and export stay in main. */
export type ZoomAction = 'zoom-in' | 'zoom-out' | 'zoom-reset'
export type MenuAction = 'new-notebook' | 'toggle-notebooks' | 'undo' | 'redo' | 'pen' | 'select' | 'eraser' | 'pan' | 'settings' | 'conversation' | ZoomAction

type Unsubscribe = () => void

// ---- The bridge

export interface InkshellApi {
  notebooks: {
    /** Newest first. Never empty: main creates one on first launch. */
    list(): Promise<NotebookSummary[]>
    /** Opens the notebook and remembers it as the one to show at the next launch. */
    open(notebookId: string): Promise<Notebook>
    /** The notebook that was open when the app last quit. */
    openLast(): Promise<Notebook>
    create(): Promise<Notebook>
    rename(request: RenameNotebook): Promise<NotebookSummary>
    /** Atomic. Does not touch title or messages. */
    save(request: SaveNotebook): Promise<void>
    /** Recoverable with `restore` until the app quits; then it goes to the macOS Trash. */
    remove(notebookId: string): Promise<void>
    restore(notebookId: string): Promise<NotebookSummary>
    /** Any change to the list, including a notebook naming itself. */
    onChanged(listener: (notebooks: NotebookSummary[]) => void): Unsubscribe
  }
  tutor: {
    status(): Promise<TutorStatus>
    /** Runs the checks again. */
    recheck(): Promise<TutorStatus>
    choose(provider: Provider): Promise<void>
    /** Puts the command that installs it on the clipboard. */
    copyInstall(provider: Provider): Promise<void>
    /** Starts the provider's own login. Progress arrives through onStatus. */
    signIn(): Promise<void>
    onStatus(listener: (status: TutorStatus) => void): Unsubscribe
    /** Resolves once the student's message is saved and the turn is on its way. Rejects if this notebook is busy. */
    send(request: TurnRequest): Promise<void>
    cancel(turnId: string): Promise<void>
    onEvent(listener: (event: TutorEvent) => void): Unsubscribe
  }
  canvas: {
    /** One handler. It may take a while to answer: marks wait until the pen has rested. */
    onRequest(handler: (request: CanvasRequest) => Promise<CanvasResult>): Unsubscribe
    /** Main stopped waiting for this request: the turn was cancelled or took too long. Nothing may be drawn for it any more. */
    onCancelled(listener: (requestId: string) => void): Unsubscribe
  }
  settings: {
    get(): Promise<Settings>
    /** Saved at once. A theme also takes effect at once, for the whole app: `prefers-color-scheme` follows it. */
    set(change: Partial<Settings>): Promise<void>
  }
  app: {
    onMenu(listener: (action: MenuAction) => void): Unsubscribe
    /**
     * Main calls this before quitting, closing or exporting, and waits for the promise. If it rejects, the board
     * could not be saved, and main must ask before anything is thrown away.
     */
    onFlush(handler: () => Promise<void>): Unsubscribe
  }
}

declare global {
  interface Window {
    inkshell: InkshellApi
  }
}
