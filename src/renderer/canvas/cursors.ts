import { type RefObject, useEffect } from 'react'
import type { Settings } from '../../shared/types'
import { amount } from '../styles/tokens'
import type { PenColor, PenWidth } from './ink'

export type Cursor = Settings['cursor']

/** Drawn at its real size around the point where ink lands, which is 0, 0. Every edge falls on a whole pixel. */
interface Shape {
  path: string
  isSolid: boolean
}

const circle = (across: number): string => `M${-across / 2} 0a${across / 2} ${across / 2} 0 1 0 ${across} 0a${across / 2} ${across / 2} 0 1 0 ${-across} 0Z`

export function shapeOf(cursor: Cursor, width: PenWidth, zoom = 1): Shape {
  // The mark the pen is about to make: its thickness, and its color.
  if (cursor === 'dot') return { path: circle(Math.max(2, Math.round(amount(`--cursor-${width}`) * zoom))), isSolid: true }
  // Easy to find and to line up. The middle stays open for the writing.
  if (cursor === 'crosshair') return { path: 'M0 -9V-4M0 4V9M-9 0H-4M4 0H9', isSolid: false }
  // The Mac's own pointer. This picture is only for the menu; on the board macOS draws it.
  return { path: 'M-4 -8V6L-0.5 3L2 8.5L4.5 7.5L2 2H6.5Z', isSolid: true }
}

/** A picture for macOS to show as the pointer, with a thin edge of paper so it stands out over ink. */
function pointer({ path, isSolid }: Shape, color: string, paper: string): string {
  const size = amount('--cursor')
  const line = amount('--cursor-line')
  // A 1 px line is sharp between two pixels when it is an even number of them wide, else in the middle of one.
  const nudge = Math.round(devicePixelRatio) % 2 ? 0.5 : 0
  const from = -size / 2 - nudge
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${from} ${from} ${size} ${size}" fill="none">` +
    `<path d="${path}" stroke="${paper}" stroke-width="${line + 2 * amount('--cursor-edge')}"/>` +
    `<path d="${path}" ${isSolid ? 'fill' : 'stroke'}="${color}" stroke-width="${isSolid ? 0 : line}"/></svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${size / 2} ${size / 2}, crosshair`
}

/**
 * The pointers for the pen and the eraser, as CSS values the board's styles choose from. macOS draws
 * them, so they never trail behind the hand the way something drawn on the page does.
 */
export function useCursors(board: RefObject<HTMLElement | null>, cursor: Cursor, color: PenColor, width: PenWidth, zoom: number): void {
  const dotScale = cursor === 'dot' ? Math.round(zoom * 10) / 10 : 1
  useEffect(() => {
    const draw = () => {
      const style = getComputedStyle(document.documentElement)
      const read = (name: string) => style.getPropertyValue(name).trim()
      const ink = read(color === 'ink' ? '--ink' : `--pen-${color}`)
      const paper = read('--paper')
      const pen = cursor === 'arrow' ? 'default' : pointer(shapeOf(cursor, width, dotScale), ink, paper)
      // As wide as what it erases.
      const eraser = pointer({ path: circle(amount('--eraser') - amount('--cursor-line')), isSolid: false }, read('--ink'), paper)
      board.current?.style.setProperty('--pen-cursor', pen)
      board.current?.style.setProperty('--eraser-cursor', eraser)
    }
    draw()
    const theme = matchMedia('(prefers-color-scheme: dark)')
    theme.addEventListener('change', draw)
    // Also fires when the window moves to a screen with other pixels.
    window.addEventListener('resize', draw)
    return () => {
      theme.removeEventListener('change', draw)
      window.removeEventListener('resize', draw)
    }
  }, [board, cursor, color, width, dotScale])
}
