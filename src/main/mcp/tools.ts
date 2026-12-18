import { randomUUID } from 'node:crypto'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { canvasCommandSchema, elementSkeletonSchema, placementSchema, rectSchema } from '../../shared/schemas'
import type { CanvasCommand, CanvasResult } from '../../shared/types'
import { describeImage, layoutHeader } from '../acp/context'
import type { FormulaWorker } from './math-worker'
import { toolGuidance } from '../acp/prompts'
import { sanitizeSvg } from './svg-sanitize'

export type Dispatch = (command: CanvasCommand, signal?: AbortSignal) => Promise<CanvasResult>
const label = z.string().trim().min(1).max(200).describe('Short name of this object')
const place = {
  label: label.optional(),
  placement: placementSchema
    .describe('Hint or top-left board coordinates (exact for elements, preferred for SVG and math). Defaults to below_work.')
    .optional()
}
// agy checks the advertised schema as draft 2020-12. The SDK emits tuples in
// draft-07 syntax, so advertise fixed-length arrays and validate tuples below.
const [shape, line, text] = elementSkeletonSchema.options
const skeleton = z.union([
  shape,
  line.extend({
    points: z.array(z.array(z.number()).length(2)).min(2).max(200)
  }),
  text
])
const rect = rectSchema.extend({ width: z.number().positive(), height: z.number().positive() })

export function registerTools(server: McpServer, dispatch: Dispatch, renderMath: FormulaWorker['render']) {
  async function run(command: CanvasCommand): Promise<CallToolResult> {
    const result = await dispatch(canvasCommandSchema.parse(command))
    if (!result.ok)
      return { isError: true, content: [{ type: 'text', text: result.code + ': ' + result.message }] }
    if (result.type !== 'capture') return { content: [{ type: 'text', text: JSON.stringify(result) }] }
    const { image, board } = result
    return {
      content: [
        {
          type: 'text',
          text: [...layoutHeader(board), image ? describeImage(image) : 'Empty area'].join('\n')
        },
        ...(image
          ? [
              {
                type: 'image' as const,
                mimeType: 'image/png',
                data: Buffer.from(image.data).toString('base64')
              }
            ]
          : [])
      ]
    }
  }

  server.registerTool(
    'canvas_inspect',
    {
      description: toolGuidance.canvas_inspect,
      inputSchema: z.strictObject({
        scope: z.enum(['viewport', 'full', 'region']),
        region: rect.describe('Required for region. Board x,y,width,height.').optional()
      })
    },
    async ({ scope, region }) => {
      if (scope === 'region' && !region) throw new Error('Supply region with x, y, width, height')
      return run({ type: 'capture', area: scope === 'region' ? region! : scope })
    }
  )
  server.registerTool(
    'canvas_insert_math',
    {
      description: toolGuidance.canvas_insert_math,
      inputSchema: z.strictObject({
        latex: z.string().min(1).max(4000).describe('Bare LaTeX without dollar signs'),
        scale: z.number().min(0.5).max(4).describe('1 means 24 px type').optional(),
        ...place
      })
    },
    async ({ latex, scale, label, placement }) => {
      return run({
        type: 'insert-svg',
        kind: 'math',
        objectId: randomUUID(),
        ...(await renderMath(latex, scale)),
        source: latex,
        label: label ?? null,
        placement: placement ?? 'below_work'
      })
    }
  )
  server.registerTool(
    'canvas_insert_svg',
    {
      description: toolGuidance.canvas_insert_svg,
      inputSchema: z.strictObject({
        ...place,
        label,
        svg: z
          .string()
          .min(1)
          .max(200000)
          .describe(
            'SVG with viewBox, currentColor ink strokes, fill="none" for unfilled shapes, no background or CSS'
          ),
        width: z.number().positive().max(4000).describe('Board width in px, aspect preserved').optional()
      })
    },
    async ({ svg, label, placement, width }) => {
      const clean = sanitizeSvg(svg, width)
      return run({
        type: 'insert-svg',
        kind: 'svg',
        objectId: randomUUID(),
        ...clean,
        source: clean.svg,
        label,
        placement: placement ?? 'below_work'
      })
    }
  )
  server.registerTool(
    'canvas_insert_elements',
    {
      description: toolGuidance.canvas_insert_elements,
      inputSchema: z.strictObject({
        ...place,
        elements: z
          .array(skeleton)
          .min(1)
          .max(200)
          .describe('Group-relative x,y. Line and arrow points are [dx,dy] offsets from x,y.')
      })
    },
    async ({ elements, label, placement }) =>
      run({
        type: 'insert-elements',
        objectId: randomUUID(),
        elements: z.array(elementSkeletonSchema).parse(elements),
        label: label ?? null,
        placement: placement ?? 'below_work'
      })
  )
  server.registerTool(
    'canvas_highlight',
    {
      description: toolGuidance.canvas_highlight,
      inputSchema: z.strictObject({
        target: rect.describe('Exact term bounds in board units'),
        style: z.enum(['box', 'underline', 'circle']).optional(),
        label: label.optional()
      })
    },
    async ({ target, style, label }) =>
      run({
        type: 'highlight',
        objectId: randomUUID(),
        target,
        style: style ?? 'circle',
        label: label ?? null
      })
  )
  server.registerTool(
    'canvas_remove',
    {
      description: toolGuidance.canvas_remove,
      inputSchema: z.strictObject({ objectId: z.string().min(1).max(200) })
    },
    async ({ objectId }) => run({ type: 'remove', objectId })
  )
}
