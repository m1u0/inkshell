import type { ReactNode } from 'react'
import type { PenColor } from '../canvas/ink'
import type { Tool } from '../canvas/Whiteboard'
import { EraserIcon, PenIcon, SelectIcon, UndoIcon } from './icons'

interface Props {
  title: string
  tool: Tool
  color: PenColor
  canUndo: boolean
  /** Faded out while the student writes. */
  away: boolean
  listOpen: boolean
  penMenuOpen: boolean
  onTitle(): void
  onPen(): void
  onSelect(): void
  onEraser(): void
  onUndo(): void
  /** The open menu, if any. */
  children: ReactNode
}

/** The notebook's title and the tools, flat on the paper. */
export function TopRow({ title, tool, color, canUndo, away, listOpen, penMenuOpen, onTitle, onPen, onSelect, onEraser, onUndo, children }: Props) {
  return (
    <header>
      <div className="drag-corner" />
      <div className="drag-strip" />
      <div className="title chrome" data-away={away}>
        <button className="button title-button" onClick={onTitle} aria-expanded={listOpen} title="Notebooks  ⌘O">
          <span>{title}</span>
        </button>
      </div>
      <div className="tools chrome" data-away={away} role="toolbar" aria-label="Pen tools">
        <button
          className="button tool"
          data-color={tool === 'pen' ? color : undefined}
          onClick={onPen}
          aria-label="Pen"
          aria-pressed={tool === 'pen'}
          aria-expanded={tool === 'pen' ? penMenuOpen : undefined}
          title="Pen. Click again for color and width"
        >
          <PenIcon />
        </button>
        <button className="button tool" onClick={onSelect} aria-label="Select" aria-pressed={tool === 'select'} title="Select. Draw around something to move it or ask about it">
          <SelectIcon />
        </button>
        <button className="button tool" onClick={onEraser} aria-label="Eraser" aria-pressed={tool === 'eraser'} title="Eraser">
          <EraserIcon />
        </button>
        <button className="button tool" onClick={onUndo} aria-label="Undo" aria-disabled={!canUndo} title="Undo  ⌘Z">
          <UndoIcon />
        </button>
      </div>
      {children}
    </header>
  )
}
