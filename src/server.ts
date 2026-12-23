import { createServer, type IncomingMessage } from 'node:http'
import { timingSafeEqual, createHash, randomBytes } from 'node:crypto'
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { extname, join } from 'node:path'
import { WebSocketServer, type WebSocket } from 'ws'
import { openUsers, type Role } from './users.ts'
import { openStore } from './store.ts'
import { createMonitor, type Result } from './monitor.ts'
import { createOidc, type OidcOptions } from './oidc.ts'
import { createAlerts, type SmtpOptions } from './alerts.ts'
import { createMcp } from './mcp.ts'
import { RANGES } from './api.ts'
import { createAdmin } from './admin.ts'
import { createDashboards } from './dashboards.ts'
import { createUpdates } from './updates.ts'

export type Options = {
  publicKey: string; secretKey: string; dbPath: string; port: number
  host?: string; publicUrl?: string; oidc?: OidcOptions; retentionDays?: number; smtp?: SmtpOptions
  /** Where to look for new releases; leave out to never ask. */
  releasesUrl?: string
  /** Only tests change this. */
  pagerDutyUrl?: string
}

const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' }

// Built UI and public files are read once; only these exact paths are ever served.
function loadAssets() {
  const assets = new Map<string, { type: string; body: Buffer }>()
  for (const dir of ['../web/dist', '../public']) {
    const root = join(import.meta.dirname, dir)
    if (!existsSync(root)) continue
    for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
      const type = types[extname(file)]
      if (type) assets.set('/' + file, { type, body: readFileSync(join(root, file)) })
    }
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
  const assets = loadAssets()
  const users = openUsers(opts.dbPath)
  const store = openStore(opts.dbPath, { retentionDays: opts.retentionDays })
  const monitor = createMonitor(store, assets.has('/helper.mjs') ? createHash('sha256').update(assets.get('/helper.mjs')!.body).digest('hex') : undefined)
  const alerts = createAlerts(store, monitor, opts.smtp, opts.pagerDutyUrl)
  const mcp = createMcp(store, monitor)
  const updates = createUpdates(opts.releasesUrl)

  // shortcut: sessions and lockouts live in memory, a restart signs everyone out.
  // A role is stored only for provider sign-ins; local users are looked up on each request.
  const sessions = new Map<string, { name: string; expires: number; role?: Role }>()
  const failures = new Map<string, { count: number; until: number }>()
  const secure = opts.publicUrl?.startsWith('https:') ? '; Secure' : ''
  // Which key each live agent connection used, so revoking a key can cut it off.
  const connections = new Map<WebSocket, string>()
  const admin = createAdmin(store, {
    dbPath: opts.dbPath,
    users,
    // Password logins only: provider sessions carry their own role and are not local users.
    signOut: name => sessions.forEach((s, id) => { if (s.name === name && !s.role) sessions.delete(id) }),
    disconnect: key => connections.forEach((used, socket) => { if (used === key) socket.terminate() }),
  })
  const features = [alerts.api, mcp.api, admin.api, createDashboards(store)]
  const authorized = (pub: unknown, sec: unknown, server?: string) =>
    (same(pub, opts.publicKey) && same(sec, opts.secretKey)) || admin.check(String(pub), String(sec), server)

  const token = (req: IncomingMessage) => /(?:^|;\s*)session=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1] ?? ''
  const currentUser = (req: IncomingMessage) => {
    const session = sessions.get(token(req))
    if (!session || session.expires <= Date.now()) return
    return session.role ? { name: session.name, role: session.role } : users.find(session.name)
  }
  if (opts.oidc && !opts.publicUrl) throw new Error('OIDC needs the public URL, to build the redirect address')
  const oidc = opts.oidc && createOidc(opts.oidc, opts.publicUrl!.replace(/\/$/, '') + '/api/oidc/callback')
  const signIn = (name: string, role?: Role) => {
    const id = randomBytes(32).toString('base64url')
    sessions.set(id, { name, role, expires: Date.now() + SESSION_MS })
    return id
  }

  const audit = (user: string, server: string, id: number, what: string, result: Result) => {
    const name = monitor.servers().find(s => s.name === server)?.processes.find(p => p.id === id)?.name ?? 'unknown'
    monitor.record({
      at: Date.now(), server, process: name, processId: id, type: 'action',
      message: `${what} by ${user}: ${result.ok ? 'done' : 'failed, ' + (result.message ?? 'PM2 refused')}`,
    })
  }

  const http = createServer(async (req, res) => {
    const reply = (code: number, body: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers }).end(JSON.stringify(body))
    }
    const cookie = (value: string, seconds: number) =>
      ({ 'set-cookie': `session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${secure}` })
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const method = req.method ?? 'GET'
      const path = url.pathname
      const route = `${method} ${path}`

      if (path === '/mcp') return await mcp.handle(req, res)
      if (route === 'POST /api/node/verifyPM2') {
        const data = await readJson(req)
        if (!authorized(data?.public_id, data?.private_id)) return reply(401, { msg: 'unknown key' })
        const base = opts.publicUrl || `http://${req.headers.host}`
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
        return reply(200, user, cookie(signIn(user.name), SESSION_MS / 1000))
      }
      if (route === 'GET /api/auth') return reply(200, { sso: Boolean(oidc), password: users.list().length > 0 })
      if (oidc && (route === 'GET /api/oidc/login' || route === 'GET /api/oidc/callback')) {
        const fail = (code: number, message: string) =>
          res.writeHead(code, { 'content-type': 'text/html; charset=utf-8' }).end(`<p>${message}</p><p><a href="/">Back to Procpulse</a></p>`)
        try {
          if (path === '/api/oidc/login') {
            const flow = await oidc.begin()
            // Lax, because the provider sends the browser back from another site.
            return res.writeHead(302, {
              location: flow.url,
              'set-cookie': `oidc=${flow.id}; Path=/api/oidc; HttpOnly; SameSite=Lax; Max-Age=600${secure}`,
            }).end()
          }
          const flowId = /(?:^|;\s*)oidc=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1] ?? ''
          const user = await oidc.finish(flowId, url.search)
          if (user === 'denied') return fail(403, 'This account is not allowed to use Procpulse.')
          return res.writeHead(302, { location: '/', ...cookie(signIn(user.name, user.role), SESSION_MS / 1000) }).end()
        } catch (error) {
          console.warn(`sign-in failed: ${(error as Error).message}`)
          return fail(path === '/api/oidc/login' ? 502 : 401, 'Sign-in failed. Try again.')
        }
      }
      if (route === 'POST /api/logout') {
        sessions.delete(token(req))
        return reply(200, {}, cookie('', 0))
      }

      if (path.startsWith('/api/')) {
        const user = currentUser(req)
        if (!user) return reply(401, { msg: 'login required' })
        let body: any
        if (method !== 'GET') {
          if (user.role !== 'admin') return reply(403, { msg: 'admins only' })
          // Other sites on the same domain can send cookies, but cannot send JSON without permission.
          if (!req.headers['content-type']?.startsWith('application/json')) return reply(415, { msg: 'send JSON' })
          body = await readJson(req)
        }
        const q = (name: string) => url.searchParams.get(name) ?? undefined
        const num = (name: string) => (q(name) === undefined ? undefined : Number(q(name)))
        const target = () => [String(body?.server), Number(body?.id)] as const

        switch (route) {
          case 'GET /api/me': return reply(200, user)
          case 'GET /api/version': return reply(200, updates.version())
          case 'GET /api/users': return user.role !== 'admin' ? reply(403, { msg: 'admins only' }) : reply(200, [
            ...users.list().map(u => ({ ...u, source: 'password' })),
            ...(oidc?.people() ?? []).map(u => ({ ...u, source: 'sso' })),
          ])
          case 'GET /api/servers': return reply(200, monitor.servers())
          case 'GET /api/events': return reply(200, store.events())
          case 'GET /api/trends': return reply(200, store.trends(RANGES[q('range') ?? '1h'] ?? RANGES['1h']))
          case 'GET /api/issues': return reply(200, store.issues())
          case 'GET /api/logs':
            return reply(200, store.logs({ server: q('server'), pid: num('id'), search: q('q'), after: num('after'), until: num('until'), limit: num('limit') || undefined }))
          case 'GET /api/process': {
            const found = monitor.process(q('server') ?? '', num('id') ?? NaN, RANGES[q('range') ?? '1h'] ?? RANGES['1h'])
            return found ? reply(200, found) : reply(404, { msg: 'no such process' })
          }
          case 'GET /api/profiles': return reply(200, store.profiles())
          case 'GET /api/profile': {
            if (user.role !== 'admin') return reply(403, { msg: 'admins only' })
            const profile = store.profile(num('id') ?? 0)
            if (!profile) return reply(404, { msg: 'no such profile' })
            const file = `${profile.process}.${profile.type}`.replace(/[^\w.-]/g, '_')
            return res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${file}"` }).end(profile.data)
          }
          case 'POST /api/control': {
            const [server, id] = target()
            const result = await monitor.control(server, id, String(body?.action))
            audit(user.name, server, id, String(body?.action).slice(0, 20), result)
            return reply(200, result)
          }
          case 'GET /api/config':
            if (user.role !== 'admin') return reply(403, { msg: 'admins only' })
            return reply(200, await monitor.settings(q('server') ?? '', num('id') ?? NaN))
          case 'POST /api/config': {
            const [server, id] = target()
            const result = await monitor.configure(server, id, body?.settings)
            audit(user.name, server, id, `settings ${JSON.stringify(body?.settings ?? null).slice(0, 200)}`, result)
            return reply(200, result)
          }
          case 'POST /api/action': {
            const [server, id] = target()
            const result = await monitor.action(server, id, String(body?.name))
            audit(user.name, server, id, `action ${String(body?.name).slice(0, 60)}`, result)
            return reply(200, result)
          }
          case 'POST /api/profile': {
            const [server, id] = target()
            const type = body?.type === 'heap' ? 'heap' : 'cpu'
            const result = monitor.profile(server, id, type, Math.min(Math.max(Number(body?.seconds) || 10, 1), 60))
            audit(user.name, server, id, `${type} profile`, result)
            return reply(200, result)
          }
        }
        for (const feature of features) {
          const answer = await feature({ method, path, url, user, body })
          if (answer) return reply(...answer)
        }
        return reply(404, { msg: 'not found' })
      }

      // Page addresses belong to the UI's router; anything that looks like a file must exist.
      const isPage = !path.startsWith('/api/') && !path.startsWith('/assets/') && !extname(path)
      const asset = method === 'GET' && assets.get(isPage ? '/index.html' : path)
      if (asset) return res.writeHead(200, { 'content-type': asset.type }).end(asset.body)
      reply(404, { msg: 'not found' })
    } catch (error) {
      console.error(error)
      if (!res.headersSent) reply(500, { msg: 'something went wrong' })
      else res.end()
    }
  })

  const wss = new WebSocketServer({
    server: http,
    path: '/agent',
    maxPayload: 64 * 1024 * 1024,
    verifyClient: ({ req }: { req: IncomingMessage }) => authorized(req.headers['x-km-public'], req.headers['x-km-secret'], String(req.headers['x-km-server'] || 'unknown')),
  })

  wss.on('connection', (socket, req) => {
    connections.set(socket, String(req.headers['x-km-public']))
    socket.on('close', () => connections.delete(socket))
    const name = String(req.headers['x-km-server'] || 'unknown')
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

  await new Promise<void>(resolve => http.listen(opts.port, opts.host ?? '127.0.0.1', resolve))

  return {
    port: (http.address() as { port: number }).port,
    async close() {
      wss.clients.forEach(c => c.terminate())
      wss.close()
      await mcp.close()
      alerts.close()
      updates.close()
      await new Promise<void>(resolve => {
        http.closeAllConnections()
        http.close(() => resolve())
      })
      // Socket close handlers run a moment later; they touch only memory.
      store.close()
      users.close()
    },
  }
}
