import { randomUUID } from 'node:crypto'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { canvasCommandSchema, contentSchema, elementSkeletonSchema, placementSchema, rectSchema, roleSchema } from '../../shared/schemas'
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

export function registerTools(server: McpServer, dispatch: Dispatch, renderContent: FormulaWorker['render']) {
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
    'canvas_place',
    {
      description: toolGuidance.canvas_place,
      inputSchema: z.strictObject({
        ...place,
        content: contentSchema.describe('Markdown with $inline$ and $$display$$ LaTeX').optional(),
        svg: z.string().trim().min(1).max(200000)
          .describe('SVG with viewBox, fill="none" on shapes, ink strokes, readable UTF-8 labels, no background, CSS, comments, or HTML entities. Placed below content.').optional(),
        role: roleSchema.describe('Use problem for a new exercise. Defaults to note with content, figure otherwise.').optional(),
        width: z.number().positive().max(4000).describe('Column width in board units, or width of a lone figure or equation').optional()
      })
    },
    async ({ content, svg, role, width, label, placement }) => {
      if (!content && !svg) throw new Error('Supply content, svg, or both')
      const figure = svg ? sanitizeSvg(svg, content ? undefined : width) : undefined
      const runs = content ? await renderContent(content) : []
      const equation = runs.length === 1 && runs[0]?.type === 'math' && runs[0].display
      return run({
        type: 'place',
        objectId: randomUUID(),
        kind: !content ? 'svg' : equation && !figure ? 'math' : 'content',
        role: role ?? (content ? 'note' : 'figure'),
        content, runs, figure, width,
        label: label ?? null,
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
