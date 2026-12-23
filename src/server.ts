import { createServer, type IncomingMessage } from 'node:http'
import { timingSafeEqual, createHash } from 'node:crypto'
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { extname, join } from 'node:path'
import { WebSocketServer, type WebSocket } from 'ws'
import jsonPatch from 'fast-json-patch'

export type Options = { publicKey: string; secretKey: string; port: number; publicUrl?: string }
type Server = { name: string; online: boolean; socket: WebSocket; status?: any }

const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' }
const webDir = join(import.meta.dirname, '../web/dist')

// Built UI is read once; only these exact paths are ever served.
function loadAssets() {
  const assets = new Map<string, { type: string; body: Buffer }>()
  if (!existsSync(webDir)) return assets
  for (const file of readdirSync(webDir, { recursive: true, encoding: 'utf8' })) {
    const type = types[extname(file)]
    if (type) assets.set('/' + file, { type, body: readFileSync(join(webDir, file)) })
  }
  return assets
}

const hash = (v: unknown) => createHash('sha256').update(String(v)).digest()
const same = (a: unknown, b: string) => timingSafeEqual(hash(a), hash(b))

export async function start(opts: Options) {
  const servers = new Map<string, Server>()
  const assets = loadAssets()
  const authorized = (pub: unknown, sec: unknown) => same(pub, opts.publicKey) && same(sec, opts.secretKey)

  const view = () => [...servers.values()].map(({ name, online, status }) => ({
    name,
    online,
    hostname: status?.data?.server?.hostname ?? null,
    processes: (status?.data?.process ?? []).map((p: any) => ({
      id: p.pm_id, name: p.name, status: p.status, cpu: p.cpu, memory: p.memory,
      restarts: p.restart_time, startedAt: p.pm_uptime,
    })),
  }))

  const http = createServer((req, res) => {
    const reply = (code: number, body: unknown) => {
      res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    }
    if (req.method === 'GET' && req.url === '/api/servers') return reply(200, view())
    if (req.method === 'POST' && req.url === '/api/node/verifyPM2') {
      let body = ''
      req.on('data', chunk => {
        body += chunk
        if (body.length > 100_000) req.destroy()
      })
      req.on('end', () => {
        let data: any
        try { data = JSON.parse(body) } catch {}
        if (!authorized(data?.public_id, data?.private_id)) return reply(401, { msg: 'unknown key' })
        const base = opts.publicUrl ?? `http://${req.headers.host}`
        reply(200, { active: true, endpoints: { ws: base.replace(/^http/, 'ws') + '/agent' } })
      })
      return
    }
    const asset = req.method === 'GET' && assets.get(req.url === '/' ? '/index.html' : req.url!)
    if (asset) return res.writeHead(200, { 'content-type': asset.type }).end(asset.body)
    reply(404, { msg: 'not found' })
  })

  const wss = new WebSocketServer({
    server: http,
    path: '/agent',
    maxPayload: 16 * 1024 * 1024,
    verifyClient: ({ req }: { req: IncomingMessage }) => authorized(req.headers['x-km-public'], req.headers['x-km-secret']),
  })

  wss.on('connection', (socket, req) => {
    const name = String(req.headers['x-km-server'] || 'unknown')
    const server: Server = { name, online: true, socket, status: servers.get(name)?.status }
    servers.set(name, server)
    socket.on('message', raw => {
      try {
        const { channel, payload } = JSON.parse(raw.toString())
        if (channel === 'status' && payload?.data) server.status = payload
        else if (channel === 'status:patch' && server.status) {
          server.status = jsonPatch.applyPatch(server.status, payload, true, false).newDocument
        }
      } catch (error) {
        console.warn(`bad message from ${name}: ${(error as Error).message.split('\n')[0]}`)
      }
    })
    socket.on('error', () => {})
    socket.on('close', () => { server.online = false })
  })

  // shortcut: loopback only until login exists (ticket 02).
  await new Promise<void>(resolve => http.listen(opts.port, '127.0.0.1', resolve))

  return {
    port: (http.address() as { port: number }).port,
    close: () => new Promise<void>(resolve => {
      wss.clients.forEach(c => c.terminate())
      wss.close()
      http.closeAllConnections()
      http.close(() => resolve())
    }),
  }
}
