import type { Provider } from './types'

export const NAMES: Record<Provider, string> = { antigravity: 'Antigravity', claude: 'Claude Code' }

/** What their makers say to run in Terminal. */
export const INSTALL: Record<Provider, string> = {
  antigravity: 'curl -fsSL https://antigravity.google/cli/install.sh | bash',
  claude: 'curl -fsSL https://claude.ai/install.sh | bash'
}
