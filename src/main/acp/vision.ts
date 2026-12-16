import type { BoardMark, BoardState, Pointing, Rect } from '../../shared/types'

export const right = (r: Rect) => r.x + r.width
export const bottom = (r: Rect) => r.y + r.height
export const contains = (outer: Rect, inner: Rect) =>
  outer.x <= inner.x && outer.y <= inner.y && right(outer) >= right(inner) && bottom(outer) >= bottom(inner)

export const overlaps = (a: Rect, b: Rect) =>
  right(a) >= b.x && right(b) >= a.x && bottom(a) >= b.y && bottom(b) >= a.y

export function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, width: Math.max(right(a), right(b)) - x, height: Math.max(bottom(a), bottom(b)) - y }
}

function pad(r: Rect, x: number, y = x): Rect {
  return { x: r.x - x, y: r.y - y, width: r.width + 2 * x, height: r.height + 2 * y }
}

export function objects(marks: BoardMark[]) {
  const grouped = new Map<string, BoardMark>()
  for (const mark of marks) {
    if (!mark.objectId || mark.author !== 'tutor') continue
    const previous = grouped.get(mark.objectId)
    grouped.set(mark.objectId, previous ? { ...mark, bounds: union(previous.bounds, mark.bounds) } : mark)
  }
  return grouped
}

interface Move {
  from: Rect
  to: Rect
  objectId: string | null
}

function translated(before: Rect, after: Rect) {
  const tolerance = 0.0001
  return (
    Math.abs(before.width - after.width) < tolerance &&
    Math.abs(before.height - after.height) < tolerance &&
    (Math.abs(before.x - after.x) > tolerance || Math.abs(before.y - after.y) > tolerance)
  )
}

export function diffBoard(seen: BoardMark[], marks: BoardMark[]) {
  const remaining = new Map(seen.map((mark) => [mark.id, mark]))
  const added: BoardMark[] = []
  const changed: BoardMark[] = []
  const erased: BoardMark[] = []
  const known: BoardMark[] = []
  const moves = new Map<string, Move>()
  const translatedIds = new Set<string>()
  const tutor = objects(marks)
  const previousTutor = objects(seen)
  for (const mark of marks) {
    const previous = remaining.get(mark.id)
    remaining.delete(mark.id)
    if (mark.author === 'tutor') continue
    if (!previous) added.push(mark)
    else if (mark.version === previous.version) known.push(mark)
    else if (translated(previous.bounds, mark.bounds)) {
      translatedIds.add(mark.id)
      // All strokes in the same drag share one displacement. Round only
      // this grouping key, never coordinates in the model's mapping.
      const dx = mark.bounds.x - previous.bounds.x
      const dy = mark.bounds.y - previous.bounds.y
      const key = dx.toFixed(3) + ',' + dy.toFixed(3)
      const group = moves.get(key)
      moves.set(key, {
        from: group ? union(group.from, previous.bounds) : previous.bounds,
        to: group ? union(group.to, mark.bounds) : mark.bounds,
        objectId: null
      })
      known.push(mark)
    } else {
      changed.push(mark)
      if (!overlaps(previous.bounds, mark.bounds)) erased.push(previous)
    }
  }
  for (const mark of remaining.values()) if (mark.author === 'student') erased.push(mark)
  const removedTutor = [...previousTutor.values()].filter((mark) => !tutor.has(mark.objectId!))
  for (const [objectId, mark] of tutor) {
    const prior = previousTutor.get(objectId)
    if (prior && translated(prior.bounds, mark.bounds)) {
      moves.set('object:' + objectId, { from: prior.bounds, to: mark.bounds, objectId })
    }
  }
  const moved = [...moves.values()]
  const neighbors = marks.filter(
    (mark) => !translatedIds.has(mark.id) && !moves.has('object:' + mark.objectId)
  )
  const juxtaposed = moved.filter((move) =>
    neighbors.some(
      (mark) => overlaps(pad(move.to, 60), mark.bounds) && !overlaps(pad(move.from, 60), mark.bounds)
    )
  )
  return { added, changed, erased, known, tutor, removedTutor, moved, juxtaposed }
}

export type Changes = ReturnType<typeof diffBoard>

// Group by writing time, with a wider tolerance along a line than between
// lines. Short strokes (minus signs, dots) can join a nearby taller symbol.
export function writingGroups(marks: BoardMark[]) {
  const groups: { bounds: Rect; last: number }[] = []
  for (const mark of marks.toSorted((a, b) => a.changedAt - b.changedAt)) {
    const recent = groups
      .slice(-8)
      .reverse()
      .find(
        (group) => mark.changedAt - group.last < 15000 && overlaps(pad(group.bounds, 72, 10), mark.bounds)
      )
    if (recent) {
      recent.bounds = union(recent.bounds, mark.bounds)
      recent.last = mark.changedAt
    } else groups.push({ bounds: mark.bounds, last: mark.changedAt })
  }
  return groups.map((group) => group.bounds)
}

function includeLine(region: Rect, marks: BoardMark[]) {
  // Grow sideways through connected words. Keep the original vertical band
  // fixed so descenders cannot cascade into every subsequent line.
  const band = pad(region, 0, 13)
  const line = marks
    .map((m) => m.bounds)
    .filter((box) => bottom(box) >= band.y && box.y <= bottom(band) && box.height < 180 && box.width < 1100)
  const left = line.filter((box) => box.x < region.x).sort((a, b) => right(b) - right(a))
  const rest = line.filter((box) => box.x >= region.x).sort((a, b) => a.x - b.x)
  let area = region
  for (const box of [...left, ...rest]) {
    if (right(box) >= area.x - 80 && box.x <= right(area) + 80) area = union(area, box)
  }
  return pad(area, 36, 40)
}

export interface Crop {
  kind: 'overview' | 'work' | 'close-up'
  area: Rect
  maxEdge: number
  faint?: string[]
}

const edge = (area: Rect) => Math.max(area.width, area.height)
const pixels = (area: Rect) => area.width * area.height

function mergeNearby(regions: Rect[]) {
  const merged: Rect[] = []
  for (const area of regions) {
    const last = merged.at(-1)
    if (last) {
      const together = union(last, area)
      if (edge(together) <= 1250 && pixels(together) <= 1.4 * (pixels(last) + pixels(area))) {
        merged[merged.length - 1] = together
        continue
      }
    }
    merged.push(area)
  }
  return merged
}

export function chooseCrops(board: BoardState, changes: Changes, age: number, pointing: Pointing | null) {
  const crops: Crop[] = []
  const student = [...changes.added, ...changes.changed]
  const subjects = [...student, ...changes.erased]
  const close = pointing && pad(pointing.bounds, 48)
  if ((subjects.length || changes.juxtaposed.length) && board.marks.length) {
    const content = pad(board.marks.map((mark) => mark.bounds).reduce(union), 36)
    const outside = student.some((mark) => !contains(board.viewport, mark.bounds))
    const refresh =
      !changes.known.length ||
      age >= 7 ||
      outside ||
      changes.changed.length + changes.erased.length > Math.max(12, changes.known.length / 2)
    const groups = [...writingGroups(subjects), ...changes.juxtaposed.map((move) => move.to)]
    const work = mergeNearby(groups.slice(-32).map((group) => includeLine(group, board.marks)))
    const whole =
      refresh ||
      work.length > 3 ||
      groups.length > 32 ||
      work.reduce((sum, area) => sum + pixels(area), 0) > pixels(content) * 0.8
    if (whole && !(close && contains(close, content))) {
      crops.push({ kind: 'overview', area: content, maxEdge: 2048 })
    }
    // An overview already at handwriting resolution doubles as the detail.
    // On wide boards keep a separate high-density crop for the latest lines.
    if (!whole || edge(content) > 1350) {
      for (const area of work.slice(-3)) {
        if (close && contains(close, area)) continue
        if (!board.marks.some((mark) => overlaps(mark.bounds, area))) continue
        const old = changes.known.filter((mark) => overlaps(mark.bounds, area))
        const emphasize = student.some((mark) => overlaps(area, mark.bounds))
        const faint = emphasize ? old.map((mark) => mark.id) : []
        crops.push({ kind: 'work', area, maxEdge: 2560, faint: faint.length ? faint : undefined })
      }
    }
  } else if (age < 0 && board.marks.length && !pointing) {
    crops.push({
      kind: 'overview',
      area: pad(board.marks.map((mark) => mark.bounds).reduce(union), 36),
      maxEdge: 2048
    })
  }
  if (close) crops.push({ kind: 'close-up', area: close, maxEdge: 2560 })
  return crops
}
