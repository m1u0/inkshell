/**
 * The board is always stored in light colors. In dark mode this matrix recolors the canvas.
 * It is the one affine map that sends board ink, blue, red and amber exactly to their
 * dark values; everything between them, such as a tutor's diagram, follows along.
 */
const DARK_INK = [
  [0.20999, -0.58681, -0.40977, 0, 1.05205],
  [-0.52907, 0.11563, -0.3845, 0, 1.04108],
  [-0.49821, -0.70384, 0.42679, 0, 1.0099],
  [0, 0, 0, 1, 0]
] as const

export function DarkInk() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <filter id="dark-ink" colorInterpolationFilters="sRGB">
        <feColorMatrix type="matrix" values={DARK_INK.map((row) => row.join(' ')).join(' ')} />
      </filter>
    </svg>
  )
}
