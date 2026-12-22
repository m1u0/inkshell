import { amount, token } from '../styles/tokens'

export type PenColor = 'ink' | 'blue' | 'red' | 'green' | 'purple'
export type PenWidth = 'fine' | 'medium' | 'bold'

export const PEN_COLORS: readonly PenColor[] = ['ink', 'blue', 'red', 'green', 'purple']
export const PEN_WIDTHS: readonly PenWidth[] = ['fine', 'medium', 'bold']

export const boardColor = (color: PenColor | 'mark' | 'wash' | 'paper' | 'soft'): string => token(`--board-${color}`)

/**
 * Excalidraw draws a freehand stroke about 4.8 times as wide as its strokeWidth at a normal
 * writing speed. This gives the width the pen has in the design.
 */
export const strokeWidth = (width: PenWidth): number => amount(`--pen-${width}`) / 4.8
