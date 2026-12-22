/**
 * Validation schemas for everything that crosses the process boundary.
 * Main validates what it receives from the renderer and from the tutor's tool calls.
 */
import { z } from 'zod'

const finite = z.number().finite()

/** Board coordinates stay in Excalidraw scene units, independent of the current zoom. */
export const pointSchema = z.tuple([finite, finite])

export const rectSchema = z.object({
  x: finite,
  y: finite,
  width: finite.nonnegative(),
  height: finite.nonnegative()
})

export const pngSchema = z.object({
  /** Raw PNG bytes. */
  data: z.instanceof(Uint8Array),
  /** Pixel size of the image. */
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  /** The part of the board the image shows. */
  area: rectSchema
})

export const roleSchema = z.enum(['problem', 'note', 'figure'])
export const contentSchema = z.string().trim().min(1).max(8000)

/**
 * One thing on the board. Strokes are single marks; a tutor drawing made of several elements
 * appears once per element, sharing an objectId.
 */
export const boardMarkSchema = z.object({
  /** Stable for the life of the mark. */
  id: z.string(),
  /** Goes up whenever the mark changes. */
  version: z.number().int(),
  author: z.enum(['student', 'tutor']),
  kind: z.enum(['ink', 'math', 'svg', 'content', 'elements', 'highlight', 'other']),
  bounds: rectSchema,
  /** When it was drawn or last changed, in ms since 1970. */
  changedAt: finite,
  /** Set on tutor marks. */
  objectId: z.string().nullable(),
  label: z.string().nullable(),
  role: roleSchema.optional(),
  /** Only a problem needs its exact wording in the next prompt. */
  content: contentSchema.optional()
})

/** Everything on the board right now, as facts rather than pixels. Main decides what the tutor needs to see of it. */
export const boardStateSchema = z.object({
  /** The part of the board the student can see. */
  viewport: rectSchema,
  activeProblemId: z.string().optional(),
  marks: z.array(boardMarkSchema)
})

/** The loop the student drew while answering. It goes with the words, then leaves the board. Not among the marks. */
export const pointingSchema = z.object({
  bounds: rectSchema,
  /** Only the Select tool supplies ids. A pointing gesture never does. */
  selection: z.array(z.string()).optional(),
  path: z.array(pointSchema).min(3).max(400)
})

export const providerSchema = z.enum(['antigravity', 'claude'])

export const notebookIdSchema = z.uuid()

export const turnRequestSchema = z.object({
  /** Made by the renderer. Also the id of the student's message; sending it again is a retry, not a new message. */
  turnId: z.uuid(),
  notebookId: notebookIdSchema,
  text: z.string().trim().max(200_000),
  board: boardStateSchema,
  pointing: pointingSchema.nullable()
}).refine(({ text, board, pointing }) => !!text || !!pointing || board.marks.some(m => m.author === 'student' && m.kind === 'ink'),
  'A silent turn needs handwriting or a pointing loop')

/** The contents of a standard .excalidraw file. Elements stay opaque to main. */
export const sceneSchema = z.object({
  type: z.literal('excalidraw'),
  version: z.literal(2),
  source: z.string(),
  elements: z.array(z.record(z.string(), z.unknown())),
  appState: z.record(z.string(), z.unknown()),
  files: z.record(z.string(), z.record(z.string(), z.unknown()))
})

/** A tiny drawing of the student's ink for the notebook list: one SVG path and its viewBox. */
export const previewSchema = z.object({
  viewBox: z.string().max(100),
  path: z.string().max(200_000)
})

export const scrollSchema = z.object({ x: finite, y: finite, zoom: finite.min(0.25).max(4).optional(), activeProblemId: z.string().optional() })

export const saveNotebookSchema = z.object({
  notebookId: notebookIdSchema,
  /** A whole .excalidraw file as text. Crossing as text keeps a full board from stalling the pen. */
  scene: z.string().min(2),
  scroll: scrollSchema,
  preview: previewSchema.nullable()
})

export const renameNotebookSchema = z.object({
  notebookId: notebookIdSchema,
  title: z.string().trim().min(1).max(200)
})

export const placementSchema = z.union([
  z.enum(['below_work', 'right_of_work', 'center_viewport']),
  z.object({ x: finite, y: finite })
])

/** Ink is the student's own black. Mark is the tutor's amber. There is no other choice. */
const elementColorSchema = z.enum(['ink', 'mark'])

/**
 * The strict subset of Excalidraw skeletons the tutor may draw.
 * Coordinates are relative to each other; `placement` decides where the group lands.
 */
export const elementSkeletonSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.enum(['rectangle', 'ellipse', 'diamond']),
    x: finite,
    y: finite,
    width: finite.positive().max(4000),
    height: finite.positive().max(4000),
    label: z.string().max(200).optional(),
    color: elementColorSchema.optional(),
    dashed: z.boolean().optional()
  }),
  z.object({
    type: z.enum(['line', 'arrow']),
    x: finite,
    y: finite,
    /** Offsets from x, y. The first is normally [0, 0]. */
    points: z.array(pointSchema).min(2).max(200),
    label: z.string().max(200).optional(),
    color: elementColorSchema.optional(),
    dashed: z.boolean().optional()
  }),
  z.object({
    type: z.literal('text'),
    x: finite,
    y: finite,
    text: z.string().min(1).max(500),
    fontSize: finite.min(12).max(48).optional(),
    color: elementColorSchema.optional()
  })
])

const vectorSchema = z.object({ svg: z.string(), width: finite.positive(), height: finite.positive() })

/** A small typesetting vocabulary. Only the worker produces formula markup. */
const phrasing = [
  z.object({ type: z.literal('text'), text: z.string(), bold: z.boolean(), italic: z.boolean(), code: z.boolean(), heading: z.boolean() }),
  vectorSchema.extend({ type: z.literal('math'), display: z.boolean(), baseline: finite }),
  /** `indent` is how many lists the next line is in. */
  z.object({ type: z.literal('break'), gap: finite.nonnegative(), indent: z.int().nonnegative() })
] as const
export const runSchema = z.discriminatedUnion('type', [
  ...phrasing,
  /** The bullet or number of a list item. */
  z.object({ type: z.literal('marker'), text: z.string(), indent: z.int().positive() }),
  z.object({ type: z.literal('code'), text: z.string() }),
  z.object({
    type: z.literal('table'),
    /** One for each column. */
    align: z.array(z.enum(['left', 'center', 'right'])),
    /** The first is the head. */
    rows: z.array(z.array(z.array(z.discriminatedUnion('type', phrasing))))
  })
])

/** Work main asks the renderer to do on the live board, usually on behalf of a tutor tool call. */
export const canvasCommandSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('capture'),
    /** What to show: the visible board, everything with a small margin, or an exact part. */
    area: z.union([z.enum(['viewport', 'full']), rectSchema]),
    /** Longest edge of the image in pixels. Never more than 2 pixels per board unit. Default 1600. */
    maxEdge: z.number().int().min(64).max(3072).optional(),
    /** Ids of marks to draw faintly, so the others stand out. They stay readable. */
    faint: z.array(z.string()).optional(),
    /** A loop to draw on top, the way the student sees it: dashed, with a light fill. */
    loop: z.array(pointSchema).optional()
  }),
  z.object({
    type: z.literal('place'),
    objectId: z.string(),
    kind: z.enum(['math', 'svg', 'content']),
    role: roleSchema,
    content: contentSchema.optional(),
    runs: z.array(runSchema),
    figure: vectorSchema.optional(),
    width: finite.positive().max(4000).optional(),
    label: z.string().nullable(),
    placement: placementSchema
  }),
  z.object({
    type: z.literal('insert-elements'),
    objectId: z.string(),
    elements: z.array(elementSkeletonSchema).min(1).max(200),
    label: z.string().nullable(),
    placement: placementSchema
  }),
  z.object({
    type: z.literal('highlight'),
    objectId: z.string(),
    attemptId: z.string().optional(),
    target: rectSchema,
    style: z.enum(['box', 'underline', 'circle']),
    label: z.string().nullable()
  }),
  z.object({
    type: z.literal('remove'),
    objectId: z.string(),
    /** Filled by main from this turn's lasso selection, never by the model. */
    selection: z.array(boardMarkSchema).optional()
  })
])

const canvasFailureSchema = z.object({
  ok: z.literal(false),
  /** Written for the tutor, so it can correct itself. */
  message: z.string(),
  code: z.enum(['notebook-closed', 'not-found', 'not-yours', 'failed'])
})

export const canvasResultSchema = z.union([
  /** `image` is null when the area is empty. `board` is the state the image shows. */
  z.object({ ok: z.literal(true), type: z.literal('capture'), image: pngSchema.nullable(), board: boardStateSchema }),
  z.object({
    ok: z.literal(true),
    type: z.literal('placed'),
    objectId: z.string(),
    elementIds: z.array(z.string()),
    fullyInView: z.boolean(),
    replacedObjectIds: z.array(z.string()),
    bounds: rectSchema
  }),
  z.object({ ok: z.literal(true), type: z.literal('removed'), objectId: z.string() }),
  canvasFailureSchema
])

/** Renderer's answer to one canvas request. */
export const canvasReplySchema = z.object({ requestId: z.string(), result: canvasResultSchema })

/**
 * Where the student put the tutor's card. It is measured from the nearer side of the window, so it stays
 * beside that side when the window changes size.
 */
const cardSchema = z.object({
  side: z.enum(['left', 'right']),
  x: z.number().nonnegative(),
  /** Below the top row. Null: it rests on the bottom edge. */
  y: z.number().nonnegative().nullable()
})

/** What the student has chosen, in the settings menu or by arranging the window. */
export const settingsSchema = z.object({
  /** `system` follows macOS. */
  theme: z.enum(['system', 'light', 'dark']),
  /** What shows where the pen is. */
  cursor: z.enum(['dot', 'crosshair', 'arrow']),
  /** Null until the student moves it. */
  card: cardSchema.nullable()
})
export const changeSettingsSchema = settingsSchema.partial()
