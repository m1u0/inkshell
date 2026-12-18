import type { ReactNode } from 'react'
import type { ZoomAction } from '../../shared/types'
import { MAX_ZOOM, MIN_ZOOM } from '../canvas/view'
import type { PenColor } from '../canvas/ink'
import type { Tool } from '../canvas/Whiteboard'
import { EraserIcon, MinusIcon, PanIcon, PenIcon, PlusIcon, RedoIcon, SelectIcon, SettingsIcon, UndoIcon } from './icons'

/** At most one is open. */
export type Menu = 'notebooks' | 'pen' | 'settings' | null

interface Props {
  title: string
  tool: Tool
  color: PenColor
  canUndo: boolean
  canRedo: boolean
  zoom: number
  onZoom(action: ZoomAction): void
  /** A stroke passes over the row without touching it. */
  isInking: boolean
  menu: Menu
  onTitle(): void
  onTool(tool: Tool): void
  onHistory(action: 'undo' | 'redo'): void
  onSettings(): void
  /** The open menu, if any. */
  children: ReactNode
}

/** The notebook's title, the tools and the settings. Everything between them moves the window. */
export function TopRow({ title, tool, color, canUndo, canRedo, isInking, menu, zoom, onZoom, onTitle, onTool, onHistory, onSettings, children }: Props) {
  const percent = Math.round(zoom * 100)
  return (
    <header data-inking={isInking}>
      <div className="title-bar" />
      <div className="title chrome">
        <button className="button title-button" onClick={onTitle} aria-expanded={menu === 'notebooks'} title="Notebooks  ⌘O">
          <span>{title}</span>
        </button>
      </div>
      <div className="tools chrome" role="toolbar" aria-label="Pen tools">
        <button
          className="button tool"
          data-color={tool === 'pen' ? color : undefined}
          onClick={() => onTool('pen')}
          aria-label="Pen"
          aria-pressed={tool === 'pen'}
          aria-expanded={tool === 'pen' ? menu === 'pen' : undefined}
          title="Pen. Click again for color and width"
        >
          <PenIcon />
        </button>
        <button className="button tool" onClick={() => onTool('eraser')} aria-label="Eraser" aria-pressed={tool === 'eraser'} title="Eraser">
          <EraserIcon />
        </button>
        <span className="tool-divider" />
        <button className="button tool" onClick={() => onTool('select')} aria-label="Select" aria-pressed={tool === 'select'} title="Select. Draw around something to move it or ask about it">
          <SelectIcon />
        </button>
        <button className="button tool" onClick={() => onTool('pan')} aria-label="Pan" aria-pressed={tool === 'pan'} title="Pan. Drag to move the board, or hold Space and drag with any tool">
          <PanIcon />
        </button>
        <span className="tool-divider" />
        <button className="button tool" onClick={() => onHistory('undo')} aria-label="Undo" disabled={!canUndo} title="Undo  ⌘Z">
          <UndoIcon />
        </button>
        <button className="button tool" onClick={() => onHistory('redo')} aria-label="Redo" disabled={!canRedo} title="Redo  ⇧⌘Z">
          <RedoIcon />
        </button>
      </div>
      {percent !== 100 && (
        <div className="board-zoom chrome" role="group" aria-label="Board zoom">
          <button className="button tool" aria-label="Zoom out" title="Zoom out  ⌘−" disabled={zoom <= MIN_ZOOM} onClick={() => onZoom('zoom-out')}>
            <MinusIcon />
          </button>
          <button className="button tool zoom-value" aria-label="Reset zoom" title="Actual size  ⌘0" onClick={() => onZoom('zoom-reset')}>
            {percent}%
          </button>
          <button className="button tool" aria-label="Zoom in" title="Zoom in  ⌘+" disabled={zoom >= MAX_ZOOM} onClick={() => onZoom('zoom-in')}>
            <PlusIcon />
          </button>
        </div>
      )}
      <div className="settings chrome">
        <button className="button tool" onClick={onSettings} aria-label="Settings" aria-expanded={menu === 'settings'} title="Settings  ⌘,">
          <SettingsIcon />
        </button>
      </div>
      {children}
    </header>
  )
}
