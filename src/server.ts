import { createServer, type IncomingMessage } from 'node:http'
import { timingSafeEqual, createHash, randomBytes } from 'node:crypto'
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { extname, join } from 'node:path'
import { WebSocketServer, type WebSocket } from 'ws'
import jsonPatch from 'fast-json-patch'
import { openUsers } from './users.ts'

export type Options = { publicKey: string; secretKey: string; dbPath: string; port: number; host?: string; publicUrl?: string }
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

const SESSION_MS = 7 * 24 * 60 * 60 * 1000
const LOCK_MS = 15 * 60 * 1000
const MAX_FAILURES = 5

function readJson(req: IncomingMessage): Promise<any> {
  return new Promise(resolve => {
    let body = ''
    req.on('data', chunk => {
      body += chunk
      if (body.length > 100_000) req.destroy()
    })
    req.on('end', () => {
      try { resolve(JSON.parse(body)) } catch { resolve(undefined) }
    })
    req.on('error', () => resolve(undefined))
  })
}

export async function start(opts: Options) {
  const servers = new Map<string, Server>()
  const assets = loadAssets()
  const users = openUsers(opts.dbPath)
  // shortcut: sessions and lockouts live in memory, a restart signs everyone out.
  const sessions = new Map<string, { name: string; expires: number }>()
  const failures = new Map<string, { count: number; until: number }>()
  const secure = opts.publicUrl?.startsWith('https:') ? '; Secure' : ''
  const authorized = (pub: unknown, sec: unknown) => same(pub, opts.publicKey) && same(sec, opts.secretKey)

  const token = (req: IncomingMessage) => /(?:^|;\s*)session=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1] ?? ''
  const currentUser = (req: IncomingMessage) => {
    const session = sessions.get(token(req))
    return session && session.expires > Date.now() ? users.find(session.name) : undefined
  }

  const view = () => [...servers.values()].map(({ name, online, status }) => ({
    name,
    online,
    hostname: status?.data?.server?.hostname ?? null,
    processes: (status?.data?.process ?? []).map((p: any) => ({
      id: p.pm_id, name: p.name, status: p.status, cpu: p.cpu, memory: p.memory,
      restarts: p.restart_time, startedAt: p.pm_uptime,
    })),
  }))

  const http = createServer(async (req, res) => {
    const reply = (code: number, body: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers }).end(JSON.stringify(body))
    }
    const cookie = (value: string, seconds: number) =>
      ({ 'set-cookie': `session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${secure}` })
    const route = `${req.method} ${req.url}`

    if (route === 'POST /api/node/verifyPM2') {
      const data = await readJson(req)
      if (!authorized(data?.public_id, data?.private_id)) return reply(401, { msg: 'unknown key' })
      const base = opts.publicUrl ?? `http://${req.headers.host}`
      return reply(200, { active: true, endpoints: { ws: base.replace(/^http/, 'ws') + '/agent' } })
    }
    if (route === 'POST /api/login') {
      const data = await readJson(req)
      if (typeof data?.name !== 'string' || typeof data?.password !== 'string') return reply(400, { msg: 'name and password required' })
      const key = `${req.socket.remoteAddress} ${data.name.slice(0, 40)}`
      const previous = failures.get(key)
      const attempt = previous && previous.until > Date.now() ? previous : { count: 0, until: 0 }
      if (attempt.count >= MAX_FAILURES) return reply(429, { msg: 'too many attempts, try again in 15 minutes' })
      // Counted before the slow hash so parallel guesses cannot slip past the limit.
      failures.set(key, { count: attempt.count + 1, until: Date.now() + LOCK_MS })
      const user = await users.check(data.name, data.password)
      if (!user) return reply(401, { msg: 'wrong name or password' })
      failures.delete(key)
      const id = randomBytes(32).toString('base64url')
      sessions.set(id, { name: user.name, expires: Date.now() + SESSION_MS })
      return reply(200, user, cookie(id, SESSION_MS / 1000))
    }
    if (route === 'POST /api/logout') {
      sessions.delete(token(req))
      return reply(200, {}, cookie('', 0))
    }
    if (req.url?.startsWith('/api/')) {
      const user = currentUser(req)
      if (!user) return reply(401, { msg: 'login required' })
      if (route === 'GET /api/me') return reply(200, user)
      if (route === 'GET /api/servers') return reply(200, view())
      if (route === 'GET /api/users') return user.role === 'admin' ? reply(200, users.list()) : reply(403, { msg: 'admins only' })
      return reply(404, { msg: 'not found' })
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

  await new Promise<void>(resolve => http.listen(opts.port, opts.host ?? '127.0.0.1', resolve))

  return {
    port: (http.address() as { port: number }).port,
    close: () => new Promise<void>(resolve => {
      wss.clients.forEach(c => c.terminate())
      wss.close()
      http.closeAllConnections()
      http.close(() => { users.close(); resolve() })
    }),
  }
}
