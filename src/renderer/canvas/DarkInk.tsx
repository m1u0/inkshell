/**
 * The board is always stored in light colors. In dark mode this matrix recolors the canvas.
 * It sends ink exactly to its dark value and is the closest affine map that makes the four
 * pens and the tutor's amber equally light and strong. The dark --pen-* tokens are its results.
 * Everything between them, such as a tutor's diagram, follows along.
 */
const DARK_INK = [
  [0.22609, -0.88864, -0.40553, 0, 1.08775],
  [-0.44962, -0.21331, -0.27588, 0, 1.05629],
  [-0.40647, -1.04109, 0.49104, 0, 1.03232],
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
