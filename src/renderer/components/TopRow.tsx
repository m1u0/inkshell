import type { ReactNode } from 'react'
import type { PenColor } from '../canvas/ink'
import type { Tool } from '../canvas/Whiteboard'
import { EraserIcon, PenIcon, SelectIcon, SettingsIcon, UndoIcon } from './icons'

/** At most one is open. */
export type Menu = 'notebooks' | 'pen' | 'settings' | null

interface Props {
  title: string
  tool: Tool
  color: PenColor
  canUndo: boolean
  /** A stroke passes over the row without touching it. */
  isInking: boolean
  menu: Menu
  onTitle(): void
  onPen(): void
  onSelect(): void
  onEraser(): void
  onUndo(): void
  onSettings(): void
  /** The open menu, if any. */
  children: ReactNode
}

/** The notebook's title, the tools and the settings, flat on the paper. */
export function TopRow({ title, tool, color, canUndo, isInking, menu, onTitle, onPen, onSelect, onEraser, onUndo, onSettings, children }: Props) {
  return (
    <header>
      <div className="drag-corner" />
      <div className="drag-strip" />
      <div className="title chrome" data-inking={isInking}>
        <button className="button title-button" onClick={onTitle} aria-expanded={menu === 'notebooks'} title="Notebooks  ⌘O">
          <span>{title}</span>
        </button>
      </div>
      <div className="tools chrome" data-inking={isInking} role="toolbar" aria-label="Pen tools">
        <button
          className="button tool"
          data-color={tool === 'pen' ? color : undefined}
          onClick={onPen}
          aria-label="Pen"
          aria-pressed={tool === 'pen'}
          aria-expanded={tool === 'pen' ? menu === 'pen' : undefined}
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
      <div className="settings chrome" data-inking={isInking}>
        <button className="button tool" onClick={onSettings} aria-label="Settings" aria-expanded={menu === 'settings'} title="Settings  ⌘,">
          <SettingsIcon />
        </button>
      </div>
      {children}
    </header>
  )
}
