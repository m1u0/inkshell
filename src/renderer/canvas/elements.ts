import type { ExcalidrawElement, ExcalidrawFreeDrawElement } from '@excalidraw/excalidraw/element/types'
import type { Point, Rect, TutorMark } from '../../shared/types'
import { boundsOf, holds } from './geometry'

/** The tutor's signature on an element, or null for the student's own ink. */
export function tutorMark(element: ExcalidrawElement): TutorMark | null {
  const mark = element.customData?.inkshell as TutorMark | undefined
  return mark?.author === 'tutor' ? mark : null
}

export const isInk = (element: ExcalidrawElement): element is ExcalidrawFreeDrawElement => element.type === 'freedraw'

export const strokePoints = (element: ExcalidrawFreeDrawElement): Point[] => element.points.map(([x, y]) => [x + element.x, y + element.y])

const boxes = new WeakMap<ExcalidrawElement, { version: number; box: Rect }>()

/**
 * Elements are never rotated here, so the plain box is the bounding box. Remembered for each version
 * of an element, because a full board asks for thousands of these while the pen is moving.
 */
export function boxOf(element: ExcalidrawElement): Rect {
  const known = boxes.get(element)
  if (known && known.version === element.version) return known.box
  const box = measure(element)
  boxes.set(element, { version: element.version, box })
  return box
}

function measure(element: ExcalidrawElement): Rect {
  if (!('points' in element) || !element.points.length) return { x: element.x, y: element.y, width: element.width, height: element.height }
  const local = boundsOf(element.points)
  return { ...local, x: local.x + element.x, y: local.y + element.y }
}

/** Points to test against a loop or a card: every point of a stroke, the middle and corners of anything else. */
export function* marksOf(elements: readonly ExcalidrawElement[], focus?: Point): Generator<Point> {
  for (const element of elements) {
    if (isInk(element)) yield* strokePoints(element)
    else {
      // A phrase inside a typeset problem can fall between all 25 lasso sample points.
      if (focus && tutorMark(element)?.role === 'problem' && holds(boxOf(element), focus)) yield focus
      const { x, y, width, height } = boxOf(element)
      for (const fx of [0, 0.25, 0.5, 0.75, 1]) for (const fy of [0, 0.25, 0.5, 0.75, 1]) yield [x + width * fx, y + height * fy]
    }
  }
}
