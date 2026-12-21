import { spawn } from 'node:child_process'
import { constants } from 'node:fs'
import { access, mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import type { Provider } from '../../shared/types'
import { DEFAULTS } from '../storage/settings'
import { prepareProfile, sweepProfile } from './permissions'

/** How to run a tutor. Each speaks ACP on stdio; this is all that differs between them. */
export interface AgentKind {
  provider: Provider
  command: string
  /** Names a stand-in, which speaks ACP itself. For tests. */
  override: string
  /** A script of ours that speaks ACP for the command, if it does not do so itself. */
  adapter?: string
  /** Creates what it needs on disk. */
  prepare(root: string): Promise<{ cwd: string; serve: string[]; login: string[] }>
  /** Removes its copies of conversations that no notebook has, if they are Inkshell's to remove. It must not be running. */
  sweep?(root: string, inUse: Set<string>): Promise<void>
  env?: NodeJS.ProcessEnv
  /** Sent with every new or resumed session. */
  meta(systemPrompt: string, server: string): Record<string, unknown>
  /** What it calls its thinking level. */
  thinking: string
  /** What the canvas is called in every session. One that remembers closed sessions needs a new name for each. */
  canvas?: string
  /** Every open session costs a process of its own, so only the notebook in use keeps one. */
  isHeavy?: boolean
}

export const antigravity: AgentKind = {
  provider: 'antigravity',
  command: 'agy',
  override: 'INKSHELL_AGY_PATH',
  async prepare(root) {
    const { cwd, profile } = await prepareProfile(root)
    return {
      cwd,
      serve: [
        'acp',
        '--stdio',
        '--sandbox',
        '--disable-telemetry',
        '--include-default-customizations=false',
        '--gemini-dir=' + profile,
        '--agent=inkshell'
      ],
      login: ['acp', '--login', '--gemini-dir=' + profile]
    }
  },
  sweep: sweepProfile,
  meta: (systemPrompt) => ({ antigravity: { systemPrompt: { append: systemPrompt } } }),
  thinking: 'thought_level'
}

/** The student's own Claude Code, through the ACP adapter that other editors use too. */
export const claude: AgentKind = {
  provider: 'claude',
  command: 'claude',
  override: 'INKSHELL_CLAUDE_PATH',
  adapter: join(import.meta.dirname, 'claude-adapter.js'),
  async prepare(root) {
    const cwd = join(root, 'agent-cwd')
    await mkdir(cwd, { recursive: true, mode: 0o700 })
    return { cwd, serve: [], login: ['auth', 'login'] }
  },
  env: {
    // A key left in the environment would be billed instead of the account the student signed in with.
    ANTHROPIC_API_KEY: undefined,
    // Set when Inkshell itself is started from Claude Code.
    CLAUDECODE: undefined,
    // Its notes about other work have no place in a lesson, nor the reverse.
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
    // Without this, "@/some/file" in the student's words would put that file in front of the model.
    CLAUDE_CODE_DISABLE_ATTACHMENTS: '1',
    // It would silently try ten times, for minutes, before saying that the Mac is offline.
    CLAUDE_CODE_MAX_RETRIES: '3',
    // The canvas tools are few and always needed. Never make it look them up first.
    ENABLE_TOOL_SEARCH: 'false'
  },
  meta: (systemPrompt, server) => ({
    systemPrompt,
    claudeCode: {
      options: {
        // A tutor, not a coding agent: it has no other tools, and asking for one is refused.
        // Its search finds pages but hardly quotes them, unlike agy's, so it can also read one.
        tools: ['WebSearch', 'WebFetch'],
        allowedTools: ['WebSearch', 'WebFetch', 'mcp__' + server],
        // Nothing from the student's own setup: no CLAUDE.md, hooks, plugins or other servers.
        settingSources: [],
        strictMcpConfig: true,
        // A Claude Code that does not list the default model yet offers it too, treated like the one before.
        settings: {
          modelPicker: {
            options: [{ model: DEFAULTS.claude.model, label: 'Opus 5.6', behavesAs: 'claude-opus-5-5' }]
          }
        },
        // Without a name it would ask a model for one, and Inkshell never shows it.
        title: 'Inkshell',
        // Otherwise a resumed conversation keeps its first prompt, and with it the old tutor mode.
        extraArgs: { 'system-prompt-snapshot': 'off' }
      }
    }
  }),
  thinking: 'effort',
  // Names of tools come first in what the model reads. If they changed, nothing after them could come from its cache.
  canvas: 'inkshell-canvas',
  isHeavy: true
}

const directories = new Set(
  [
    ...(process.env.PATH ?? '').split(delimiter),
    join(homedir(), '.local/bin'),
    join(homedir(), 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
    '/usr/sbin',
    '/sbin'
  ].filter((path) => path.startsWith('/'))
)

/** An app opened from the Finder is not told where nvm and the like keep their commands. The student's shell knows. */
let asked: Promise<void> | undefined
let askedAt = 0
/** Gives up on the shell. Quitting does not wait for it. */
export let stopAsking = () => {}
function askShell() {
  // Both tutors want the answer, but a while later Node.js may have been installed.
  if (asked && Date.now() - askedAt < 10_000) return asked
  askedAt = Date.now()
  return (asked = new Promise((resolve) => {
    const shell = spawn(process.env.SHELL || '/bin/zsh', ['-ilc', 'printf "\\n%s" "$PATH"'], {
      detached: true,
      stdio: ['ignore', 'pipe', 'ignore']
    })
    let output = ''
    const done = () => {
      clearTimeout(timer)
      stopAsking = () => {}
      for (const path of output.split('\n').at(-1)!.split(delimiter)) if (path.startsWith('/')) directories.add(path)
      resolve()
    }
    stopAsking = () => {
      // With all it started, which could otherwise hold its output open for good.
      try {
        process.kill(-shell.pid!, 'SIGKILL')
      } catch {
        /* What still runs has left the group. */
      }
      done()
    }
    const timer = setTimeout(stopAsking, 5000)
    shell.stdout.on('data', (data) => (output += data))
    shell.once('error', done)
    shell.once('close', done)
  }))
}

/** What is beside the command comes first. An npm command needs the Node.js it was installed with, not an older one elsewhere. */
export const envOf = ({ env }: AgentKind, path: string) => ({
  ...process.env,
  ...env,
  PATH: [dirname(path), ...directories].join(delimiter)
})

/** What to start so that the command at `path` speaks ACP. */
export function serverOf(kind: AgentKind, path: string, args: string[]) {
  const env = envOf(kind, path)
  if (!kind.adapter || process.env[kind.override]) return { file: path, args, env }
  return {
    file: process.execPath,
    args: [kind.adapter],
    // Runs the script with the Node.js that is in Electron, so the student needs none.
    env: { ...env, ELECTRON_RUN_AS_NODE: '1', CLAUDE_CODE_EXECUTABLE: path }
  }
}

/** `isThorough` also looks where only the student's shell would, which takes a moment. */
export async function findCommand({ command, override }: AgentKind, isThorough = true) {
  const named = process.env[override]
  const search = async () => {
    for (const path of named ? [named] : [...directories].map((dir) => join(dir, command))) {
      try {
        await access(path, constants.X_OK)
        return path
      } catch {
        /* search remaining paths */
      }
    }
  }
  const path = await search()
  if (path || named || !isThorough) return path
  await askShell()
  return search()
}
