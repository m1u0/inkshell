import type { Activity } from '../../shared/types'

/** Loops, the way a pen idles on paper while its owner thinks. */
const LOOPS =
  'M1.70 12.15C1.83 10.41 2.50 8.44 3.51 7.35C4.53 6.25 5.85 6.10 6.93 6.98C8.02 7.86 8.81 9.71 9.06 11.50C9.32 13.28 9.04 14.88 8.57 15.41C8.11 15.93 7.51 15.34 7.31 13.97C7.11 12.60 7.34 10.53 8.07 8.93C8.79 7.33 9.99 6.29 11.18 6.40C12.37 6.51 13.50 7.77 14.12 9.46C14.75 11.15 14.86 13.17 14.58 14.39C14.31 15.60 13.68 15.94 13.26 15.20C12.83 14.47 12.65 12.71 13.01 10.92C13.37 9.13 14.27 7.41 15.40 6.73C16.52 6.06 17.83 6.46 18.78 7.73C19.72 8.99 20.27 11.03 20.30 12.70'

/** Each activity as a few pen strokes, in the order a hand would draw them. */
const STROKES: Record<Activity['kind'], readonly string[]> = {
  starting: [LOOPS],
  thinking: [LOOPS],
  // An eye.
  reading: ['M2 11c2.4-4 5.400-6 9-6s6.600 2 9 6c-2.400 4-5.400 6-9 6s-6.600-2-9-6z', 'M11 8.300a2.700 2.700 0 1 1 0 5.400 2.700 2.700 0 0 1 0-5.400z'],
  // A magnifying glass.
  inspecting: ['M13.800 13.800a6 6 0 1 1 .1-.1z', 'M14 14l5 5'],
  searching: ['M20 11a9 9 0 1 1-18 0 9 9 0 1 1 18 0', 'M2 11h18', 'M11 2c-5 5-5 13 0 18 5-5 5-13 0-18'],
  // The root of x.
  'writing-math': ['M2.500 12.500l2-1 3.200 6.500 3.800-14h8', 'M12.500 9l5 7', 'M17.500 9l-5 7'],
  // Axes, then a curve.
  drawing: ['M4 3v15h15', 'M4 15.500c4.500 0 5-9 14-9.500'],
  // A term, then the ring around it.
  marking: ['M6.800 12.300c.8-3 1.900-3.400 2.200-1.800s-.4 2.600.6 2.300 1.300-2.900 2.300-2.700.1 2.500 1 2.400 1.200-.8 1.900-1.900', 'M8.500 5.200C12 3.600 19 5 19 11s-5 6.500-8.500 6.500S3 16 3 11s4-6.800 8.500-6.500'],
  // An eraser.
  erasing: ['M8.800 18L4 13.200a1.700 1.700 0 0 1 0-2.400L10.800 4a1.700 1.700 0 0 1 2.400 0L18 8.800a1.700 1.700 0 0 1 0 2.400L11 18z', 'M7.400 7.400l7.200 7.200', 'M8.800 18h10']
}

/** What the tutor is doing, drawn over and over by an invisible pen. */
export function ActivityIcon({ kind }: { kind: Activity['kind'] }) {
  const strokes = STROKES[kind]
  return (
    <svg className="activity-icon" viewBox="0 0 22 22" aria-hidden="true">
      {strokes.map((path, i) => (
        <path key={path} d={path} pathLength={1} style={{ '--turn': i / strokes.length } as React.CSSProperties} />
      ))}
    </svg>
  )
}
