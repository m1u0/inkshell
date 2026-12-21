import { serveAcp } from '@agentclientprotocol/claude-agent-acp'

/**
 * Lets Inkshell talk to the Claude Code that the student has. Built into a file of its own, which Inkshell runs as a
 * process with the Node.js inside Electron. CLAUDE_CODE_EXECUTABLE names the Claude Code.
 */

// The protocol has stdout to itself.
console.log = console.info = console.warn = console.debug = console.error

const acp = serveAcp(undefined, { protocols: 'v1' })
const stop = () => void acp.dispose().catch(console.error).finally(() => process.exit(0))
void acp.closed.then(stop)
process.once('SIGTERM', stop)
process.stdin.resume()
