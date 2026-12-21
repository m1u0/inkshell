#!/usr/bin/env node
/** The same stand-in, given its orders the way `claude-agent-acp` is. */
process.env.FAKE_CLAUDE = '1'
await import('./fake-agy.mjs')
