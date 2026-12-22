import { PEN_COLORS, PEN_WIDTHS, type PenColor, type PenWidth } from '../canvas/ink'

const COLOR_NAMES: Record<PenColor, string> = { ink: 'Graphite', blue: 'Blue', red: 'Red', green: 'Green', purple: 'Purple' }
const WIDTH_NAMES: Record<PenWidth, string> = { fine: 'Fine', medium: 'Medium', bold: 'Bold' }

interface Props {
  color: PenColor
  width: PenWidth
  onColor(color: PenColor): void
  onWidth(width: PenWidth): void
}

/** Color and thickness, one click behind the pen. Picking one closes it. */
export function PenMenu({ color, width, onColor, onWidth }: Props) {
  return (
    <div className="card pen-menu" role="group" aria-label="Pen color and width">
      {PEN_COLORS.map((c) => (
        <button key={c} className="button swatch" onClick={() => onColor(c)} aria-label={COLOR_NAMES[c]} aria-pressed={c === color}>
          <i className="swatch-color" data-color={c} />
        </button>
      ))}
      <span className="tool-divider" />
      {PEN_WIDTHS.map((w) => (
        <button key={w} className="button swatch" onClick={() => onWidth(w)} aria-label={WIDTH_NAMES[w]} aria-pressed={w === width}>
          <i className="swatch-width" data-color={color} data-width={w} />
        </button>
      ))}
    </div>
  )
}
