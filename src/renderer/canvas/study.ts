import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI, NormalizedZoomValue } from '@excalidraw/excalidraw/types'
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { Notebook, Rect } from '../../shared/types'
import type { CardHandle } from '../components/TutorCard'
import { amount } from '../styles/tokens'
import { boxOf, isInk, tutorMark } from './elements'
import { bottom, grow, overlaps, right } from './geometry'
import { boardToScreen, MIN_ZOOM } from './view'
import type { Board } from './Whiteboard'

export interface Problem {
  id: string
  name: string
  direction: string
}

function direction(bounds: Rect, view: Rect, card: Rect) {
  if (bounds.y < view.y) return '↑'
  if (bottom(bounds) > bottom(view)) return '↓'
  if (bounds.x < view.x) return '←'
  if (right(bounds) > right(view)) return '→'
  return overlaps(card, bounds) ? '↗' : ''
}

/** A click is the only time we move the paper. Prefer a column beside the card, leaving room to write. */
function jump(api: ExcalidrawImperativeAPI, target: Rect, card: Rect) {
  const { width, height, zoom } = api.getAppState()
  const y = amount('--row-bottom')
  const regions = [
    { x: right(card), y, width: width - right(card), height: height - y },
    { x: 0, y, width: card.x, height: height - y },
    { x: 0, y, width, height: card.y - y },
    { x: 0, y: bottom(card), width, height: height - bottom(card) }
  ].map(r => grow(r, -16))
  const fit = (r: Rect) => Math.min(zoom.value, r.width / target.width, r.height / target.height)
  const area = regions.reduce((a, b) => fit(a) >= fit(b) ? a : b)
  const scale = Math.max(MIN_ZOOM, fit(area))
  const x = area.x + Math.max(0, (area.width - target.width * scale) / 2)
  api.updateScene({
    appState: {
      scrollX: x / scale - target.x,
      scrollY: area.y / scale - target.y,
      zoom: { value: scale as NormalizedZoomValue }
    },
    captureUpdate: CaptureUpdateAction.NEVER
  })
}

export function useStudy(notebook: Notebook, board: RefObject<Board | null>, card: RefObject<CardHandle | null>) {
  const seen = useRef(notebook.seenInk ?? {})
  const [unseen, setUnseen] = useState(false)
  const [problems, setProblems] = useState<Problem[]>([])
  const [active, setActive] = useState(notebook.scroll.activeProblemId)
  const newest = useRef<string | undefined>(undefined)
  const refresh = useCallback(() => {
    const live = board.current
    if (!live || !card.current || live.isInking()) return
    const elements = live.api.getSceneElements()
    setUnseen(elements.some(e => isInk(e) && seen.current[e.id] !== e.version))
    const state = live.api.getAppState()
    const y = amount('--row-bottom')
    const view = { x: 0, y, width: state.width, height: state.height - y }
    const cardBounds = card.current.rect()
    const next: Problem[] = []
    for (const element of elements) {
      const mark = tutorMark(element)
      if (mark?.role !== 'problem') continue
      const bounds = boardToScreen(boxOf(element), state)
      next.push({ id: mark.objectId, name: mark.label ?? 'Problem ' + (next.length + 1),
        direction: direction(bounds, view, cardBounds) })
    }
    const latest = next.at(-1)?.id
    // Excalidraw may emit an empty scene while loading the saved elements.
    if (latest || newest.current) {
      const changed = newest.current && newest.current !== latest
      if (changed || !next.some(p => p.id === live.activeProblemId)) live.activeProblemId = latest
      newest.current = latest
      setActive(live.activeProblemId)
    }
    setProblems(old => old.length === next.length && old.every((p, i) =>
      p.id === next[i]?.id && p.direction === next[i]?.direction && p.name === next[i]?.name) ? old : next)
  }, [board, card])

  useEffect(() => {
    const observer = new ResizeObserver(refresh)
    observer.observe(document.querySelector('.tutor-card')!)
    const stop = window.inkshell.tutor.onEvent(event => {
      if (event.notebookId !== notebook.id || event.type !== 'done' || !event.seenInk) return
      seen.current = event.seenInk
      refresh()
    })
    return () => { stop(); observer.disconnect() }
  }, [refresh, notebook.id])

  const go = (id: string) => {
    const live = board.current
    if (!live || !card.current || live.isInking()) return
    const element = live.api.getSceneElements().find(e => tutorMark(e)?.objectId === id)
    if (!element) return
    const rect = card.current.rect()
    card.current.collapse()
    live.activeProblemId = id
    setActive(id)
    jump(live.api, boxOf(element), rect)
  }
  return { unseen, problems, active, refresh, go }
}
