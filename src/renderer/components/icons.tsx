const line = { viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const

export const PenIcon = () => (
  <svg className="icon" {...line}>
    <path d="M4 16l1-4L13.500 3.500a1.800 1.800 0 0 1 2.600 0l.4.4a1.800 1.800 0 0 1 0 2.600L8 15zM12 5l3 3" />
  </svg>
)

export const EraserIcon = () => (
  <svg className="icon" {...line}>
    <path d="M8 16.500L3.600 12.100a1.500 1.500 0 0 1 0-2.200l6.300-6.300a1.500 1.500 0 0 1 2.200 0l4.300 4.300a1.500 1.500 0 0 1 0 2.200L10 16.500zM6.700 6.800l6.500 6.500M8 16.500h8.500" />
  </svg>
)

export const SelectIcon = () => (
  <svg className="icon" {...line}>
    <path d="M10 3.500c4 0 7 2.100 7 4.900s-3 4.900-7 4.900-7-2.100-7-4.900 3-4.900 7-4.900z" strokeDasharray="2.700 2.600" />
    <path d="M5.800 12.600c-1.300 1-1.100 2.800.7 3.900" />
  </svg>
)

export const PanIcon = () => (
  <svg className="icon" {...line}>
    <path d="M6 11V4.5a1.35 1.35 0 0 1 2.7 0V9 3a1.35 1.35 0 0 1 2.7 0v6-5a1.35 1.35 0 0 1 2.7 0v6-3.5a1.35 1.35 0 0 1 2.7 0V12a6 6 0 0 1-6 6h-.4a6 6 0 0 1-4.8-2.4L2.3 11a1.45 1.45 0 0 1 2.2-1.85L6 11Z" />
  </svg>
)

export const UndoIcon = () => (
  <svg className="icon" {...line}>
    <path d="M7 4L3.500 7.500 7 11M4 7.500h8a4.500 4.500 0 0 1 0 9H8" />
  </svg>
)

export const RedoIcon = () => (
  <svg className="icon" {...line}>
    <path d="M13 4l3.5 3.5L13 11M16 7.5H8a4.5 4.5 0 0 0 0 9h4" />
  </svg>
)

export const SettingsIcon = () => (
  <svg className="icon" {...line}>
    <path d="M3.5 6.5h6M14.5 6.5h2M3.5 13.5h2M10.5 13.5h6" />
    <circle cx="12" cy="6.5" r="2.5" />
    <circle cx="8" cy="13.5" r="2.5" />
  </svg>
)

export const MinusIcon = () => (
  <svg className="icon" {...line} strokeWidth={1.6}>
    <path d="M4.500 10h11" />
  </svg>
)

export const PlusIcon = () => (
  <svg className="icon" {...line} strokeWidth={1.6}>
    <path d="M10 4.500v11M4.500 10h11" />
  </svg>
)

export const ExpandIcon = () => (
  <svg className="icon" {...line}>
    <path d="M11.5 4H16v4.500M16 4l-5 5M8.500 16H4v-4.500M4 16l5-5" />
  </svg>
)

export const CollapseIcon = () => (
  <svg className="icon" {...line}>
    <path d="M15.500 9H11V4.500M11 9l5-5M4.500 11H9v4.500M9 11l-5 5" />
  </svg>
)

export const SendIcon = () => (
  <svg className="icon" {...line} strokeWidth={1.8}>
    <path d="M10 15.500v-11M5.500 9L10 4.500 14.500 9" />
  </svg>
)

export const StopIcon = () => (
  <svg className="icon" {...line}>
    <rect x="6" y="6" width="8" height="8" rx="1.500" fill="currentColor" />
  </svg>
)

export const CheckIcon = () => (
  <svg className="icon" {...line} strokeWidth={1.8}>
    <path d="M4 10.5l4 4 8-9" />
  </svg>
)
