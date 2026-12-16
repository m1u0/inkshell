import type { ReactNode } from 'react'
import type { Settings } from '../../shared/types'

export type Cursor = Settings['cursor']

/** Drawn at their real size around the point where ink lands, which is 0, 0. Every edge falls on a whole pixel. */
const SHAPES: Record<Cursor, ReactNode> = {
  // The mark the pen is about to make: its color and its thickness.
  dot: <circle className="cursor-dot" />,
  // Easy to find and to line up. The middle stays open for the writing.
  crosshair: <path className="cursor-lines" d="M0 -9V-4M0 4V9M-9 0H-4M4 0H9" />,
  // The Mac's own pointer. This picture is only for the menu; on the board macOS draws it.
  arrow: <path className="cursor-arrow" d="M-4 -8V6L-0.5 3L2 8.5L4.5 7.5L2 2H6.5Z" />
}

/** `isOnBoard` adds a thin edge of paper, so the cursor stands out over ink. */
export const CursorShape = ({ cursor, isOnBoard = false }: { cursor: Cursor; isOnBoard?: boolean }) => (
  <svg className="cursor-shape" viewBox="-12 -12 24 24" aria-hidden="true">
    {isOnBoard && <g className="cursor-edge">{SHAPES[cursor]}</g>}
    {SHAPES[cursor]}
  </svg>
)
