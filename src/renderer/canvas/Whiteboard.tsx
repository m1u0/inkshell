import { CaptureUpdateAction, Excalidraw } from '@excalidraw/excalidraw'
import type { ExcalidrawElement, ExcalidrawFreeDrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI, ExcalidrawInitialDataState, ExcalidrawProps } from '@excalidraw/excalidraw/types'
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import '@excalidraw/excalidraw/index.css'
import type { Notebook } from '../../shared/types'
import { amount } from '../styles/tokens'
import { DarkInk } from './DarkInk'
import { marksOf, strokePoints } from './elements'
import { type Cursor, CursorShape } from './CursorShape'
import { redo, undo, watchUndo } from './history'
import { boardColor, type PenColor, strokeWidth, type PenWidth } from './ink'
import { attachLasso } from './lasso'
import { attachPan } from './pan'
import { attachPen } from './pen'
import { isLoop, type Loop, loopPath } from './pointing'

export type Tool = 'pen' | 'select' | 'eraser'

/** What the rest of the app can ask of the live board. */
export interface Board {
  api: ExcalidrawImperativeAPI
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
  onCanUndo(canUndo: boolean): void
}

const UI: ExcalidrawProps['UIOptions'] = {
  canvasActions: { changeViewBackgroundColor: false, clearCanvas: false, export: false, loadScene: false, saveToActiveFile: false, toggleTheme: false, saveAsImage: false },
  tools: { image: false }
}

/** Where a 1 px line is sharp: between two pixels when it is an even number of them wide, else in the middle of one. */
const onPixel = (at: number): number => {
  const middle = Math.round(devicePixelRatio) % 2 ? 0.5 : 0
  return (Math.round(at * devicePixelRatio - middle) + middle) / devicePixelRatio
}

/** Mounted once per notebook. */
export const Whiteboard = memo(function Whiteboard(props: Props) {
  const { notebook, tool, color, width, cursor, loop } = props
  const latest = useRef(props)
  useLayoutEffect(() => {
    latest.current = props
  })

  const host = useRef<HTMLDivElement>(null)
  const dots = useRef<HTMLDivElement>(null)
  const loopShape = useRef<SVGPathElement>(null)
  const nib = useRef<HTMLDivElement>(null)
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null)

  const [scene] = useState(() => (notebook.scene ? (JSON.parse(notebook.scene) as Pick<ExcalidrawInitialDataState, 'files'> & { elements: ExcalidrawElement[] }) : { elements: [] }))
  const opened = scene.elements
  const [initialData] = useState<ExcalidrawInitialDataState>(() => ({
    ...scene,
    appState: {
      viewBackgroundColor: 'transparent',
      scrollX: notebook.scroll.x,
      scrollY: notebook.scroll.y,
      currentItemRoughness: 0,
      currentItemStrokeColor: boardColor(color),
      currentItemStrokeWidth: strokeWidth(width)
    }
  }))

  const follow = useCallback((x: number, y: number) => {
    if (dots.current) dots.current.style.backgroundPosition = `${x}px ${y}px`
    loopShape.current?.setAttribute('transform', `translate(${x} ${y})`)
  }, [])

  useEffect(() => {
    if (!api || !host.current) return
    const element = host.current
    let inking = false
    let lastInk = 0
    let recent: { stroke: ExcalidrawFreeDrawElement; at: number } | null = null

    const asLoop = (stroke: ExcalidrawFreeDrawElement): Loop | null => {
      const path = strokePoints(stroke)
      return isLoop(path, marksOf(api.getSceneElements().filter((other) => other.id !== stroke.id))) ? { path } : null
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
    const detachPan = attachPan(element, api)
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

    const hover = (event: PointerEvent) => {
      if (!nib.current) return
      const over = event.target instanceof HTMLCanvasElement
      nib.current.style.transform = `translate(${onPixel(event.clientX)}px, ${onPixel(event.clientY)}px)`
      nib.current.dataset.over = String(over)
    }
    const leave = () => nib.current && (nib.current.dataset.over = 'false')
    window.addEventListener('pointermove', hover, true)
    document.documentElement.addEventListener('pointerleave', leave)

    const stopScroll = api.onScrollChange((x, y) => {
      follow(x, y)
      latest.current.onChange()
    })
    const { scrollX, scrollY } = api.getAppState()
    follow(scrollX, scrollY)
    const stopUndo = watchUndo(element, (canUndo) => latest.current.onCanUndo(canUndo))
    latest.current.onReady(board)

    return () => {
      detachPan()
      detachLasso()
      detachPen()
      stopScroll()
      stopUndo()
      window.removeEventListener('pointermove', hover, true)
      document.documentElement.removeEventListener('pointerleave', leave)
      latest.current.onReady(null)
    }
  }, [api, opened, follow])

  useEffect(() => {
    if (!api) return
    api.setActiveTool({ type: tool === 'eraser' ? 'eraser' : 'freedraw' })
    api.updateScene({
      appState: { currentItemStrokeColor: boardColor(color), currentItemStrokeWidth: strokeWidth(width), currentItemRoughness: 0 }
    })
  }, [api, tool, color, width])

  useLayoutEffect(() => {
    if (!api) return
    const { scrollX, scrollY } = api.getAppState()
    follow(scrollX, scrollY)
  }, [api, loop, follow])

  const changed = useCallback(() => latest.current.onChange(), [])

  return (
    <div className="board" data-tool={tool} data-cursor={cursor}>
      <DarkInk />
      <div ref={dots} className="board-dots" />
      <div ref={host} className="board-canvas">
        <Excalidraw
          excalidrawAPI={setApi}
          initialData={initialData}
          onChange={changed}
          UIOptions={UI}
          theme="light"
          handleKeyboardGlobally={false}
          autoFocus={false}
          detectScroll={false}
          gridModeEnabled={false}
        />
      </div>
      <svg className="board-loop" data-holds={!!loop?.ids} aria-hidden="true">
        <path ref={loopShape} d={loop ? loopPath(loop.path) : ''} />
      </svg>
      {cursor !== 'arrow' && (
        <div ref={nib} className="nib" data-color={color} data-width={width} data-over="false">
          <CursorShape cursor={cursor} isOnBoard />
        </div>
      )}
    </div>
  )
})
