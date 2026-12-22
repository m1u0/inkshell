/**
 * The board is always stored in light colors. In dark mode this matrix recolors the canvas.
 * It sends ink exactly to its dark value and is the closest affine map that makes the four
 * pens and the tutor's amber equally light and strong. The dark --pen-* tokens are its results.
 * Everything between them, such as a tutor's diagram, follows along.
 */
const DARK_INK = [
  [0.15109, -0.71014, -0.28743, 0, 1.05472],
  [-0.43063, -0.25698, -0.21821, 0, 1.05111],
  [-0.43134, -1.32772, 0.65897, 0, 1.04605],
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
