import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { Rect } from '../../shared/types'
import { boxOf, isInk, marksOf } from './elements'
import { grow, holds, overlaps, union } from './geometry'

/** Strokes that say where the student is working now: about a line of writing. */
const RECENT = 14
/** What covering the next line costs, in marks. More than sitting on a few words. */
const NEXT_LINE = 120

/** Where the next words are likely to go: the rest of this line, and the line under it. */
export function nextLines(elements: readonly ExcalidrawElement[]): Rect | null {
  const ink = elements.filter(isInk)
  if (!ink.length) return null
  const recent = [...ink].sort((a, b) => a.updated - b.updated).slice(-RECENT)
  const last = boxOf(recent.at(-1)!)
  // Leave out strokes that belong to another part of the board.
  const line = union(recent.map(boxOf).filter((box) => Math.abs(box.y - last.y) < 120 && Math.abs(box.x - last.x) < 600))!
  return { x: line.x - 40, y: line.y - 20, width: Math.max(line.width, 260) + 220, height: line.height + 180 }
}

/** Measures how bad it would be for the card to cover a part of the board. Asked about several places at a time. */
export function crowding(elements: readonly ExcalidrawElement[]): (area: Rect) => number {
  const next = nextLines(elements)
  return (area) => {
    let count = next && overlaps(next, area) ? NEXT_LINE : 0
    const near = elements.filter((element) => overlaps(grow(boxOf(element), 1), area))
    for (const mark of marksOf(near)) if (holds(area, mark)) count++
    return count
  }
}
