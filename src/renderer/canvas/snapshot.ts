import { exportToCanvas, getCommonBounds } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { BoardState, NotebookPreview, Png, Point, Pointing, Rect, Scene } from '../../shared/types'
import { viewport } from './view'
import { boardColor, PEN_COLORS } from './ink'
import { boxOf, isInk, strokePoints, tutorMark } from './elements'
import { boundsOf, grow, overlaps, union } from './geometry'
import { type Loop, loopPath, thin } from './pointing'

/** Longest edge of an image, unless main asks for another. */
const MAX_EDGE = 1600
const MAX_SCALE = 2
/** Opacity of ink the tutor has already seen. Light enough to recede, dark enough to read. */
const FAINT = 38

/** The part of the board in the window, in scene coordinates. */
export function viewportOf(api: ExcalidrawImperativeAPI): Rect {
  return viewport(api.getAppState())
}

const PEN_OF = (): Map<string, 'ink' | 'blue' | 'red'> => new Map(PEN_COLORS.map((color) => [boardColor(color).toLowerCase(), color]))

const HALF_STROKE = 2

/** Everything on the board as facts. Main works out from these what the tutor has not seen yet. */
export function boardOf(api: ExcalidrawImperativeAPI): BoardState {
  const pens = PEN_OF()
  return {
    viewport: viewportOf(api),
    marks: api.getSceneElements().map((element) => {
      const mark = tutorMark(element)
      return {
        id: element.id,
        version: element.version,
        author: mark ? 'tutor' : 'student',
        kind: mark?.kind ?? (isInk(element) ? 'ink' : 'other'),
        // Ink has thickness, so even a dot or a level line has a size the tutor can circle.
        bounds: isInk(element) ? grow(boxOf(element), HALF_STROKE) : boxOf(element),
        changedAt: element.updated,
        color: mark ? null : (pens.get(element.strokeColor.toLowerCase()) ?? null),
        objectId: mark?.objectId ?? null,
        label: mark?.label ?? null,
        role: mark?.role,
        content: mark?.role === 'problem' && mark.kind !== 'svg' ? mark.source ?? undefined : undefined
      }
    })
  }
}

interface CaptureOptions {
  maxEdge?: number
  /** Ids of elements to draw faintly. */
  faint?: readonly string[]
  loop?: readonly Point[]
}

/** A picture of one part of the board, always in light colors. Null when nothing is drawn there. */
export async function capture(api: ExcalidrawImperativeAPI, area: Rect, { maxEdge = MAX_EDGE, faint = [], loop }: CaptureOptions): Promise<Png | null> {
  const faded = new Set(faint)
  const elements = settled(api)
    .filter((element) => overlaps(grow(boxOf(element), 4), area))
    .map((element) => (faded.has(element.id) ? { ...element, opacity: FAINT } : element))
  if (!elements.length && !loop) return null
  const scale = Math.min(MAX_SCALE, maxEdge / Math.max(area.width, area.height))
  const width = Math.max(1, Math.round(area.width * scale))
  const height = Math.max(1, Math.round(area.height * scale))

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  context.fillStyle = boardColor('paper')
  context.fillRect(0, 0, width, height)

  if (elements.length) {
    const margin = 16
    const drawn = await exportToCanvas({
      elements,
      files: api.getFiles(),
      appState: { exportBackground: false, viewBackgroundColor: 'transparent', exportWithDarkMode: false },
      exportPadding: margin,
      getDimensions: (w: number, h: number) => ({ width: w * scale, height: h * scale, scale })
    })
    const [left, top] = getCommonBounds(elements)
    context.drawImage(drawn, (left - margin - area.x) * scale, (top - margin - area.y) * scale)
  }

  if (loop) {
    const path = new Path2D(loopPath(loop))
    context.setTransform(scale, 0, 0, scale, -area.x * scale, -area.y * scale)
    context.fillStyle = boardColor('soft')
    context.fill(path)
    context.strokeStyle = boardColor('ink')
    context.lineWidth = 1.5
    context.setLineDash([5, 5])
    context.stroke(path)
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('The board could not be turned into an image.')
  return { data: new Uint8Array(await blob.arrayBuffer()), width, height, area }
}

/** Box around everything on the board, or null when it is empty. */
export const contentOf = (api: ExcalidrawImperativeAPI): Rect | null => union(api.getSceneElements().map(boxOf))

/** The whole board with a margin, for exporting or for the tutor to step back. */
export function wholeBoard(api: ExcalidrawImperativeAPI): Rect | null {
  const content = contentOf(api)
  return content && grow(content, 24)
}

export const pointingAt = (loop: Loop): Pointing => ({
  bounds: boundsOf(loop.path), path: thin(loop.path, 200), selection: loop.ids && [...loop.ids]
})

// ---- What is saved

/** The board with every tutor drawing fully there, even while one is still fading in. */
const settled = (api: ExcalidrawImperativeAPI): ExcalidrawElement[] =>
  api.getSceneElements().map((element) => (element.opacity < 100 && tutorMark(element) ? { ...element, opacity: 100 } : element))

/** The board as the text of an .excalidraw file. */
export function sceneOf(api: ExcalidrawImperativeAPI): string {
  const elements = settled(api)
  const used = new Set(elements.map((element) => (element.type === 'image' ? element.fileId : null)))
  const files = Object.fromEntries(Object.entries(api.getFiles()).filter(([id]) => used.has(id as never)))
  return JSON.stringify({
    type: 'excalidraw',
    version: 2,
    source: 'inkshell',
    elements: elements as unknown as Scene['elements'],
    appState: { viewBackgroundColor: boardColor('paper') },
    files: files as unknown as Scene['files']
  } satisfies Scene)
}

/** The latest lines of ink, small, for the notebook list. */
export function previewOf(elements: readonly ExcalidrawElement[]): NotebookPreview | null {
  const strokes = elements.filter(isInk).filter((element) => element.points.length > 1)
  if (!strokes.length) return null
  const box = union(strokes.map(boxOf))!
  // Wide enough to read, cut to the shape of the page in the list (7 to 5).
  const width = Math.min(Math.max(box.width + 40, 320), 560)
  const view = { x: box.x - 20, y: box.y - 20, width, height: (width * 5) / 7 }
  const path = strokes
    .filter((element) => overlaps(boxOf(element), view))
    .map((element) => `M${thin(strokePoints(element), 24).map(([x, y]) => `${Math.round(x)} ${Math.round(y)}`).join('L')}`)
    .join('')
  return { viewBox: [view.x, view.y, view.width, view.height].map(Math.round).join(' '), path: path.slice(0, 200_000) }
}
