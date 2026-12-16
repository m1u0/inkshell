import type { Settings } from '../../shared/types'
import { type Cursor, shapeOf } from '../canvas/cursors'
import type { PenColor, PenWidth } from '../canvas/ink'

const THEMES: [Settings['theme'], string][] = [
  ['system', 'Auto'],
  ['light', 'Light'],
  ['dark', 'Dark']
]
const CURSORS: [Cursor, string][] = [
  ['dot', 'Dot'],
  ['crosshair', 'Crosshair'],
  ['arrow', 'Arrow']
]

interface Props {
  settings: Settings
  color: PenColor
  width: PenWidth
  onChange(change: Partial<Settings>): void
}

const CursorPicture = ({ path, isSolid }: { path: string; isSolid: boolean }) => (
  <svg className="cursor-picture" viewBox="-12 -12 24 24" data-solid={isSolid} aria-hidden="true">
    <path d={path} />
  </svg>
)

/** Two choices, each shown as what it is. It stays open, so they can be compared. */
export function SettingsMenu({ settings, color, width, onChange }: Props) {
  return (
    <div className="card settings-menu" role="group" aria-label="Settings">
      <span>Theme</span>
      <div className="settings-choices" role="group" aria-label="Theme">
        {THEMES.map(([theme, name]) => (
          <button key={theme} className="button settings-choice" onClick={() => onChange({ theme })} aria-pressed={theme === settings.theme}>
            {name}
          </button>
        ))}
      </div>
      <span>Cursor</span>
      <div className="settings-choices" role="group" aria-label="Cursor">
        {CURSORS.map(([cursor, name]) => (
          <button
            key={cursor}
            className="button settings-choice"
            data-color={cursor === 'arrow' ? 'ink' : color}
            onClick={() => onChange({ cursor })}
            aria-label={name}
            aria-pressed={cursor === settings.cursor}
            title={name}
          >
            <CursorPicture {...shapeOf(cursor, width)} />
          </button>
        ))}
      </div>
    </div>
  )
}
