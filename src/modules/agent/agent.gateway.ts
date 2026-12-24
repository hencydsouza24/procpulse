// The websocket that PM2 agents and Procpulse helpers stay connected to.
import type { IncomingMessage, Server } from 'node:http'
import { WebSocketServer, type WebSocket } from 'ws'
import type { KeyService } from '../key/key.service.ts'
import type { Monitor } from '../monitor/monitor.service.ts'

const serverName = (req: IncomingMessage) => String(req.headers['x-km-server'] || 'unknown')

export function createAgentGateway(http: Server, keys: KeyService, monitor: Monitor) {
  // Which key each live connection used, so revoking a key can cut it off.
  const connections = new Map<WebSocket, string>()
  const wss = new WebSocketServer({
    server: http,
    path: '/agent',
    maxPayload: 64 * 1024 * 1024,
    // Agents try again after either refusal.
    verifyClient: ({ req }: { req: IncomingMessage }, answer: (accepted: boolean, code?: number) => void) => {
      keys.check(req.headers['x-km-public'], req.headers['x-km-secret'], serverName(req)).then(known => answer(known, 401), () => answer(false, 503))
    },
  })

  wss.on('connection', (socket, req) => {
    connections.set(socket, String(req.headers['x-km-public']))
    socket.on('close', () => connections.delete(socket))
    const name = serverName(req)
    const send = (message: unknown) => socket.send(JSON.stringify(message))
    const helper = req.headers['x-procpulse-role'] === 'helper' ? monitor.helper(name, send) : undefined
    const agent = helper ? undefined : monitor.agent(name, send)
    socket.on('message', raw => {
      try {
        const message = JSON.parse(raw.toString())
        if (helper) helper.receive(message)
        else agent!.receive(message.channel, message.payload)
      } catch (error) {
        console.warn(`bad message from ${name}: ${(error as Error).message.split('\n')[0]}`)
      }
    })
    socket.on('error', () => {})
    socket.on('close', () => (helper ?? agent!).close())
  })

  return {
    disconnect: (publicKey: string) => connections.forEach((used, socket) => { if (used === publicKey) socket.terminate() }),
    close() {
      wss.clients.forEach(c => c.terminate())
      wss.close()
    },
  }
}
export type AgentGateway = ReturnType<typeof createAgentGateway>
