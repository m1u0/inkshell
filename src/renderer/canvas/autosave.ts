import { useCallback, useEffect, useRef, useState } from 'react'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { Notebook } from '../../shared/types'
import { amount } from '../styles/tokens'
import { previewOf, sceneOf } from './snapshot'
import type { Board } from './Whiteboard'

export interface Autosave {
  /** Something changed. Saves after a pause, and never in the middle of a stroke. */
  touch(): void
  /** Saves now, if anything changed. Rejects if that was not possible. */
  flush(): Promise<void>
  /** Saves until nothing is left, also what is drawn meanwhile. For just before the board goes away. */
  settle(): Promise<void>
  /** The last save failed, and what is on the board is only in memory. */
  isFailing: boolean
}

/** Changes whenever the board does. */
const keyOf = (elements: readonly ExcalidrawElement[], x: number, y: number, zoom = 1, active = ''): string =>
  `${x},${y},${zoom},${active};${elements.map((element) => `${element.id}:${element.version}:${element.versionNonce}`)}`

const keyOfBoard = ({ api, activeProblemId }: Board): string => {
  const { scrollX, scrollY, zoom } = api.getAppState()
  return keyOf(api.getSceneElements(), scrollX, scrollY, zoom.value, activeProblemId)
}

/** Keeps one notebook's board on disk. */
export function useAutosave({ id: notebookId, scroll }: Pick<Notebook, 'id' | 'scroll'>, board: { current: Board | null }): Autosave {
  const timer = useRef(0)
  /** The board as it is on disk. Null until Excalidraw has loaded it, so an empty board is never saved over it. */
  const saved = useRef<string | null>(null)
  const pending = useRef<Promise<void> | null>(null)
  const [isFailing, setFailing] = useState(false)

  const flush = useCallback(async () => {
    clearTimeout(timer.current)
    // A concurrent flush must observe the write's outcome, then re-read the
    // board in case another stroke arrived while the write was in flight.
    while (pending.current) await pending.current
    const now = board.current
    if (!now || saved.current === null) return
    const key = keyOfBoard(now)
    if (key === saved.current) return
    const { scrollX, scrollY, zoom } = now.api.getAppState()
    try {
      pending.current = window.inkshell.notebooks.save({
        notebookId,
        scene: sceneOf(now.api),
        scroll: { x: scrollX, y: scrollY, zoom: zoom.value, activeProblemId: now.activeProblemId },
        preview: previewOf(now.api.getSceneElements())
      })
      await pending.current
      saved.current = key
      setFailing(false)
    } catch (reason) {
      setFailing(true)
      throw reason
    } finally {
      pending.current = null
    }
  }, [notebookId, board])

  const settle = useCallback(async () => {
    for (;;) {
      while (board.current?.isInking()) await new Promise((resolve) => setTimeout(resolve, 50))
      await flush()
      const now = board.current
      if (!now || saved.current === null || (!pending.current && !now.isInking() && keyOfBoard(now) === saved.current)) return
    }
  }, [board, flush])

  const touch = useCallback(() => {
    if (!board.current) return
    // Against what was read, not what is there now: the pen may already have written something.
    saved.current ??= keyOf(board.current.opened, scroll.x, scroll.y, scroll.zoom, scroll.activeProblemId)
    clearTimeout(timer.current)
    const later = () => {
      timer.current = window.setTimeout(() => (board.current?.isInking() ? later() : void flush().catch(console.error)), amount('--t-save'))
    }
    later()
  }, [scroll, board, flush])

  useEffect(() => window.inkshell.app.onFlush(flush), [flush])
  useEffect(() => () => clearTimeout(timer.current), [])

  return { touch, flush, settle, isFailing }
}
