import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import type { FormulaWorker } from './math-worker'
import { registerTools, type Dispatch } from './tools'

type ObserveCall = (name: unknown, args: unknown) => (() => void) | undefined

export async function startServer(renderContent: FormulaWorker['render']) {
  // agy keeps MCP names even after session/close and renames a server
  // if its bearer changes. Give each new route an unused name up front,
  // unless the caller has one that can stay.
  let nextRoute = 1
  const routes = new Map<string, { dispatch: () => Dispatch | undefined; observe?: ObserveCall }>()
  const http = createServer(async (request, response) => {
    const route = routes.get(request.headers.authorization ?? '')
    if (!route || request.url !== '/mcp' || request.headers.origin || request.headers.host !== host) {
      response.writeHead(403).end()
      return
    }
    if (request.method !== 'POST') {
      response.writeHead(405, { Allow: 'POST' }).end()
      return
    }
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true
    })
    const server = new McpServer({ name: 'inkshell-canvas', version: '1.0.0' })
    const call = new AbortController()
    response.once('close', () => {
      call.abort()
      void server.close().catch(console.error)
    })
    try {
      // Bind at request arrival. MathJax may finish after a cancellation
      // and the following turn must never inherit that drawing.
      const dispatch = route.dispatch()
      registerTools(
        server,
        (command) => {
          if (!dispatch) throw new Error('No active turn')
          call.signal.throwIfAborted()
          return dispatch(command, call.signal)
        },
        renderContent
      )
      await server.connect(transport)
      // Observe tools/call as soon as the authenticated JSON is parsed,
      // before validation, SVG sanitizing or a cold MathJax worker.
      const receive = transport.onmessage!
      transport.onmessage = (message, extra) => {
        if ('method' in message && message.method === 'tools/call') {
          const done = route.observe?.(message.params?.name, message.params?.arguments)
          if (done) response.once('close', done)
        }
        receive(message, extra)
      }
      await transport.handleRequest(request, response)
    } catch {
      if (!response.headersSent) response.writeHead(500)
      response.end()
    }
  })
  await new Promise<void>((resolve, reject) => {
    http.once('error', reject)
    http.listen(0, '127.0.0.1', resolve)
  })
  const address = http.address()
  if (!address || typeof address === 'string') throw new Error('Canvas server failed to bind')
  const host = '127.0.0.1:' + address.port
  return {
    route(dispatch: () => Dispatch | undefined, observe?: ObserveCall, name = 'inkshell-canvas-' + nextRoute++) {
      const token = 'Bearer ' + randomBytes(32).toString('hex')
      routes.set(token, { dispatch, observe })
      return {
        config: {
          type: 'http',
          name,
          url: 'http://' + host + '/mcp',
          headers: [{ name: 'Authorization', value: token }]
        },
        revoke: () => routes.delete(token)
      }
    },
    close() {
      routes.clear()
      http.close()
      http.closeAllConnections()
    }
  }
}
export type CanvasServer = Awaited<ReturnType<typeof startServer>>
