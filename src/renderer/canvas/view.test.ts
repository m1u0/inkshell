import { expect, it } from 'vitest'
import { boardToScreen, boundedScroll, nextZoom, screenToBoard, viewport, zoomAt } from './view'

const view = { width: 1440, height: 900, zoom: { value: 1 }, scrollX: 0, scrollY: 0 }

it('keeps the pointer on the same board point and maps screen obstructions in both directions', () => {
  const zoomed = { ...view, ...zoomAt(view, 2, 600, 350) }
  expect(viewport(zoomed)).toEqual({ x: 300, y: 175, width: 720, height: 450 })
  const card = { x: 600, y: 350, width: 340, height: 160 }
  const area = screenToBoard(card, zoomed)
  expect(area).toEqual({ x: 600, y: 350, width: 170, height: 80 })
  expect(boardToScreen(area, zoomed)).toEqual(card)
  expect(zoomAt(zoomed, 1, 600, 350)).toMatchObject({ scrollX: 0, scrollY: 0 })
})

it('steps cleanly from a pinch, resets, and respects both ends of the zoom range', () => {
  expect(nextZoom(1.24, 'zoom-in')).toBe(1.25)
  expect(nextZoom(1.24, 'zoom-out')).toBe(1.1)
  expect(nextZoom(1.249, 'zoom-in')).toBe(1.5)
  expect(zoomAt(view, 1.002, 0, 0).zoom.value).toBe(1.002)
  expect(nextZoom(2, 'zoom-reset')).toBe(1)
  expect(zoomAt(view, 0, 0, 0).zoom.value).toBe(0.25)
  expect(zoomAt(view, 12, 0, 0).zoom.value).toBe(4)
})

it('reserves space above and beside the starting page, then follows writing without clipping old work', () => {
  const topLeft = { ...view, scrollX: 5000, scrollY: 5000 }
  const bottomRight = { ...view, scrollX: -5000, scrollY: -5000 }
  expect(boundedScroll(topLeft, null)).toEqual({ scrollX: 720, scrollY: 144 })
  expect(boundedScroll(bottomRight, { x: 600, y: 300, width: 20, height: 40 })).toEqual({ scrollX: -720, scrollY: -220 })
  expect(boundedScroll({ ...topLeft, width: 720 }, null).scrollX).toBe(360)
  expect(boundedScroll({ ...topLeft, zoom: { value: 0.25 } }, null)).toEqual({ scrollX: 2880, scrollY: 1494 })
  const work = { x: -1200, y: -450, width: 4200, height: 3200 }
  expect(boundedScroll(topLeft, work)).toEqual({ scrollX: 1272, scrollY: 570 })
  expect(boundedScroll(bottomRight, work)).toEqual({ scrollX: -1632, scrollY: -2630 })
})
