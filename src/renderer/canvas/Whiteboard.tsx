import { CaptureUpdateAction, Excalidraw } from '@excalidraw/excalidraw'
import type { ExcalidrawElement, ExcalidrawFreeDrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI, ExcalidrawInitialDataState, ExcalidrawProps, NormalizedZoomValue, Zoom } from '@excalidraw/excalidraw/types'
import { type DragEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import '@excalidraw/excalidraw/index.css'
import type { Notebook } from '../../shared/types'
import { amount } from '../styles/tokens'
import { DarkInk } from './DarkInk'
import { boxOf, marksOf, strokePoints } from './elements'
import { type Cursor, useCursors } from './cursors'
import { type HistoryState, redo, undo, watchHistory } from './history'
import { boardColor, type PenColor, strokeWidth, type PenWidth } from './ink'
import { attachLasso } from './lasso'
import { attachPan } from './pan'
import { attachPen } from './pen'
import { isLoop, type Loop, loopPath } from './pointing'

export type Tool = 'pen' | 'select' | 'eraser' | 'pan'

/** What the rest of the app can ask of the live board. */
export interface Board {
  api: ExcalidrawImperativeAPI
  activeProblemId?: string
  /** What was read from disk, to tell whether anything has changed since. */
  opened: readonly ExcalidrawElement[]
  undo(): void
  redo(): void
  isInking(): boolean
  /** Resolves once the pen has been up for a moment. */
  penRests(): Promise<void>
  /** If the last thing drawn was a loop, takes it off the board and returns it. */
  takeRecentLoop(): Loop | null
}

interface Props {
  notebook: Pick<Notebook, 'id' | 'scene' | 'scroll'>
  tool: Tool
  color: PenColor
  width: PenWidth
  cursor: Cursor
  loop: Loop | null
  /** While the student is answering, a loop points instead of drawing. */
  answering: boolean
  onReady(board: Board | null): void
  onInking(inking: boolean): void
  onLoop(loop: Loop | null): void
  /** The student tapped empty paper with the select tool. */
  onSelectDone(): void
  onChange(): void
  zoom: number
  onZoomChange(scale: number): void
  onHistoryChange(state: HistoryState): void
}

const UI: ExcalidrawProps['UIOptions'] = {
  canvasActions: { changeViewBackgroundColor: false, clearCanvas: false, export: false, loadScene: false, saveToActiveFile: false, toggleTheme: false, saveAsImage: false },
  tools: { image: false }
}

/** Excalidraw would open a dropped drawing in place of the student's own. */
const refuse = (event: DragEvent) => {
  event.preventDefault()
  event.stopPropagation()
}

/** Mounted once per notebook. */
export function Whiteboard(props: Props) {
  const { notebook, tool, color, width, cursor, loop } = props
  const latest = useRef(props)
  useLayoutEffect(() => {
    latest.current = props
  })

  const host = useRef<HTMLDivElement>(null)
  const dots = useRef<HTMLDivElement>(null)
  const loopShape = useRef<SVGPathElement>(null)
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null)

  const [scene] = useState(() => (notebook.scene ? (JSON.parse(notebook.scene) as Pick<ExcalidrawInitialDataState, 'files'> & { elements: ExcalidrawElement[] }) : { elements: [] }))
  const opened = scene.elements
  const [initialData] = useState<ExcalidrawInitialDataState>(() => ({
    ...scene,
    appState: {
      // Excalidraw may finish loading after the tool was set below, and would go back to its own.
      activeTool: { type: 'freedraw', customType: null, locked: false, lastActiveTool: null },
      viewBackgroundColor: 'transparent',
      scrollX: notebook.scroll.x,
      scrollY: notebook.scroll.y,
      zoom: { value: (notebook.scroll.zoom ?? 1) as NormalizedZoomValue },
      currentItemRoughness: 0,
      currentItemStrokeColor: boardColor(color),
      currentItemStrokeWidth: strokeWidth(width)
    }
  }))

  const follow = useCallback((x: number, y: number, { value }: Zoom) => {
    if (dots.current) {
      const gap = amount('--dot-gap') * value
      dots.current.style.opacity = String(Math.min(1, value * 1.5))
      dots.current.style.backgroundSize = `${gap}px ${gap}px`
      dots.current.style.backgroundPosition = `${x * value}px ${y * value}px`
    }
    loopShape.current?.setAttribute('transform', `scale(${value}) translate(${x} ${y})`)
    latest.current.onZoomChange(value)
  }, [])

  useEffect(() => {
    if (!api || !host.current) return
    const element = host.current
    let inking = false
    let lastInk = 0
    let recent: { stroke: ExcalidrawFreeDrawElement; at: number } | null = null

    const asLoop = (stroke: ExcalidrawFreeDrawElement): Loop | null => {
      const path = strokePoints(stroke)
      const { x, y, width, height } = boxOf(stroke)
      const others = api.getSceneElements().filter(other => other.id !== stroke.id)
      const marks = marksOf(others, [x + width / 2, y + height / 2])
      return isLoop(path, marks, api.getAppState().zoom.value) ? { path } : null
    }
    const loops = new Set<string>()
    const clearLoops = () =>
      api.updateScene({
        elements: api.getSceneElementsIncludingDeleted().filter((other) => !loops.has(other.id)),
        captureUpdate: CaptureUpdateAction.NEVER
      })
    const take = (stroke: ExcalidrawFreeDrawElement) => {
      loops.add(stroke.id)
      clearLoops()
    }

    const onDown = () => {
      inking = true
      lastInk = Date.now()
      latest.current.onInking(true)
    }
    const onUp = () => {
      inking = false
      lastInk = Date.now()
      latest.current.onInking(false)
    }

    // Each may keep a press for itself, so the order matters: moving the paper, selecting, writing.
    const detachPan = attachPan(element, api, () => inking, () => latest.current.tool === 'pan')
    const detachLasso = attachLasso(element, api, {
      isActive: () => latest.current.tool === 'select',
      current: () => latest.current.loop,
      onDown,
      onUp,
      draw: (path) => loopShape.current?.setAttribute('d', loopPath(path)),
      onSelect: (found) => latest.current.onLoop(found),
      onDone: () => latest.current.onSelectDone()
    })
    const detachPen = attachPen(element, api, {
      onDown,
      onUp,
      onStroke: (stroke) => {
        recent = { stroke, at: Date.now() }
        if (!latest.current.answering) return
        const found = asLoop(stroke)
        if (!found) return
        take(stroke)
        recent = null
        latest.current.onLoop(found)
      }
    })

    const board: Board = {
      api,
      opened,
      activeProblemId: notebook.scroll.activeProblemId,
      undo: () => undo(element),
      redo: () => {
        redo(element)
        // Excalidraw still remembers a loop as a stroke. It must not come back as ink.
        if (!api.getSceneElements().some((other) => loops.has(other.id))) return
        clearLoops()
        redo(element)
      },
      isInking: () => inking,
      penRests: () =>
        new Promise((resolve) => {
          const check = () => {
            const wait = inking ? amount('--t-pen-rest') : lastInk + amount('--t-pen-rest') - Date.now()
            if (wait <= 0) resolve()
            else setTimeout(check, Math.max(wait, 50))
          }
          check()
        }),
      takeRecentLoop: () => {
        const last = api.getSceneElements().at(-1)
        if (!recent || last?.id !== recent.stroke.id || Date.now() - recent.at > amount('--t-recent-loop')) return null
        const found = asLoop(recent.stroke)
        if (found) take(recent.stroke)
        recent = null
        return found
      }
    }

    const stopScroll = api.onScrollChange(follow)
    const { scrollX, scrollY, zoom } = api.getAppState()
    follow(scrollX, scrollY, zoom)
    const stopHistory = watchHistory(element, (state) => latest.current.onHistoryChange(state))
    latest.current.onReady(board)

    return () => {
      detachPan()
      detachLasso()
      detachPen()
      stopScroll()
      stopHistory()
      latest.current.onReady(null)
    }
  }, [api, opened, follow])

  useEffect(() => {
    if (!api) return
    api.setActiveTool({ type: tool === 'eraser' ? 'eraser' : 'freedraw' })
    api.updateScene({ appState: { currentItemStrokeColor: boardColor(color), currentItemStrokeWidth: strokeWidth(width) } })
  }, [api, tool, color, width])

  useCursors(host, cursor, color, width, props.zoom)

  const changed = useCallback(() => latest.current.onChange(), [])

  return (
    <div className="board" data-tool={tool}>
      <DarkInk />
      <div ref={dots} className="board-dots" />
      <div ref={host} className="board-canvas" onDropCapture={refuse}>
        <Excalidraw
          excalidrawAPI={setApi}
          initialData={initialData}
          onChange={changed}
          UIOptions={UI}
          detectScroll={false}
        />
      </div>
      <svg className="board-loop" aria-hidden="true">
        <path ref={loopShape} vectorEffect="non-scaling-stroke" d={loop ? loopPath(loop.path) : ''} />
      </svg>
    </div>
  )
}
