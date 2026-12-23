// Model Context Protocol endpoint for agents, and the API tokens that protect it.
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ApiHandler } from './api.ts'
import type { Monitor } from './monitor.ts'
import type { Store } from './store.ts'

export function createMcp(_store: Store, _monitor: Monitor) {
  return {
    api: (() => undefined) as ApiHandler,
    async handle(_req: IncomingMessage, res: ServerResponse) {
      res.writeHead(404).end()
    },
    async close() {},
  }
}
