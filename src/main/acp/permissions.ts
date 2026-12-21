import { mkdir, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { atomicWrite } from '../storage/settings'

const canvasArgs = z.object({
  ServerName: z.string(),
  ToolName: z.enum([
    'canvas_highlight',
    'canvas_inspect',
    'canvas_place',
    'canvas_insert_elements',
    'canvas_remove'
  ])
})

const permission = z.object({
  // Only agy names its tools here. Claude's are allowed by name when its session opens, so anything it asks for is refused.
  toolCall: z.object({ name: z.string().optional(), args: z.unknown().optional(), rawInput: z.unknown().optional() }),
  options: z.array(z.object({ kind: z.string(), optionId: z.string() }))
})

export function decidePermission(params: unknown, server: string | undefined) {
  const parsed = permission.safeParse(params)
  if (parsed.success) {
    const { toolCall, options } = parsed.data
    const args = canvasArgs.safeParse(toolCall.args)
    const raw = canvasArgs.safeParse(toolCall.rawInput ?? toolCall.args)
    const canvas =
      toolCall.name === 'call_mcp_tool' &&
      args.success &&
      raw.success &&
      args.data.ServerName === server &&
      raw.data.ServerName === server &&
      args.data.ToolName === raw.data.ToolName
    const safe = canvas || (!!server && toolCall.name === 'search_web')
    const option = options.find((o) => o.kind === (safe ? 'allow_once' : 'reject_once'))
    if (option) return { outcome: { outcome: 'selected', optionId: option.optionId } }
  }
  return { outcome: { outcome: 'cancelled' } }
}

// Failed setup is also a shutdown boundary. Wait for siblings to finish
// renaming or cleaning their temporary files before returning an error.
async function complete(writes: Promise<unknown>[]) {
  const results = await Promise.allSettled(writes)
  const failure = results.find((result) => result.status === 'rejected')
  if (failure) throw failure.reason
}

// agy uses the macOS keychain for login. Give it a private customization and
// conversation directory, isolated from the user's coding agent and plugins.
export async function prepareProfile(root: string) {
  const cwd = join(root, 'agent-cwd')
  const profile = join(root, 'tutor-profile')
  const config = join(profile, 'config')
  const cli = join(profile, 'antigravity-cli')
  await complete(
    [cwd, join(config, 'agents'), cli].map((dir) => mkdir(dir, { recursive: true, mode: 0o700 }))
  )
  await complete([
    atomicWrite(
      join(config, 'agents', 'inkshell.md'),
      `---
name: inkshell
description: Inkshell study tutor
mainAgent: true
excludeDefaultComponents: true
inheritMcp: true
tools: [search_web]
---
# Instructions
`
    ),
    atomicWrite(
      join(cli, 'settings.json'),
      JSON.stringify({
        permissions: {
          deny: ['command(*)', 'read_file(*)', 'write_file(*)', 'read_url(*)'],
          ask: ['mcp(*/*)']
        }
      })
    ),
    // These helpers remain in agy's toolset even with an explicit list. They may
    // execute without a permission request, so reject before execution too.
    atomicWrite(
      join(config, 'hooks.json'),
      JSON.stringify({
        inkshell: {
          PreToolUse: [
            {
              matcher:
                '^(manage_task|list_resources|read_resource|run_command|view_file|write_to_file|invoke_subagent|read_url_content)$',
              hooks: [{ type: 'command', command: `echo '{"decision":"deny","reason":"Use canvas tools or search_web"}'` }]
            }
          ]
        }
      })
    )
  ])
  return { cwd, profile }
}

const ownerOf = (file: string) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?=\.|$)/.exec(file)?.[0]

/**
 * agy cannot delete a conversation, but it keeps each in files of its own, in this private profile.
 * Removes those that no notebook has. agy must not be running.
 */
export async function sweepProfile(root: string, inUse: Set<string>) {
  const cli = join(root, 'tutor-profile', 'antigravity-cli')
  const remove = (path: string) => rm(join(cli, path), { recursive: true, force: true })
  const old = await Promise.all(
    // The messages, the same with the student's pictures, and when each was last read.
    ['conversations', 'brain', 'annotations'].map(async (dir) =>
      (await readdir(join(cli, dir)).catch(() => []))
        .filter((file) => {
          const id = ownerOf(file)
          return id && !inUse.has(id)
        })
        .map((file) => join(dir, file))
    )
  )
  const index = 'conversation_summaries.db'
  // These hold their titles. agy makes new ones from what is left. It never removes its logs.
  const titles = old.flat().length
    ? [index, index + '-wal', index + '-shm', join('cache', 'conversation_metadata.json')]
    : []
  await complete([...old.flat(), ...titles, 'log'].map(remove))
}
