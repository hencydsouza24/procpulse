import { createServer, type IncomingMessage } from 'node:http'
import { timingSafeEqual, createHash, randomBytes } from 'node:crypto'
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { extname, join } from 'node:path'
import { WebSocketServer } from 'ws'
import { openUsers, type Role } from './users.ts'
import { createMonitor } from './monitor.ts'
import { createOidc, type OidcOptions } from './oidc.ts'

export type Options = { publicKey: string; secretKey: string; dbPath: string; port: number; host?: string; publicUrl?: string; oidc?: OidcOptions }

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
  const monitor = createMonitor()
  const assets = loadAssets()
  const users = openUsers(opts.dbPath)
  // shortcut: sessions and lockouts live in memory, a restart signs everyone out.
  // A role is stored only for provider sign-ins; local users are looked up on each request.
  const sessions = new Map<string, { name: string; expires: number; role?: Role }>()
  const failures = new Map<string, { count: number; until: number }>()
  const secure = opts.publicUrl?.startsWith('https:') ? '; Secure' : ''
  const authorized = (pub: unknown, sec: unknown) => same(pub, opts.publicKey) && same(sec, opts.secretKey)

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

  const http = createServer(async (req, res) => {
    const reply = (code: number, body: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers }).end(JSON.stringify(body))
    }
    const cookie = (value: string, seconds: number) =>
      ({ 'set-cookie': `session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${secure}` })
    const url = new URL(req.url ?? '/', 'http://localhost')
    const route = `${req.method} ${url.pathname}`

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
        if (url.pathname === '/api/oidc/login') {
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
        return fail(url.pathname === '/api/oidc/login' ? 502 : 401, 'Sign-in failed. Try again.')
      }
    }
    if (route === 'POST /api/logout') {
      sessions.delete(token(req))
      return reply(200, {}, cookie('', 0))
    }
    if (req.url?.startsWith('/api/')) {
      const user = currentUser(req)
      if (!user) return reply(401, { msg: 'login required' })
      if (route === 'GET /api/me') return reply(200, user)
      if (route === 'GET /api/servers') return reply(200, monitor.servers())
      if (route === 'GET /api/events') return reply(200, monitor.events())
      if (route === 'GET /api/process') {
        const found = monitor.process(url.searchParams.get('server') ?? '', Number(url.searchParams.get('id') ?? NaN))
        return found ? reply(200, found) : reply(404, { msg: 'no such process' })
      }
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
    const server = monitor.connect(name)
    socket.on('message', raw => {
      try {
        const { channel, payload } = JSON.parse(raw.toString())
        server.receive(channel, payload)
      } catch (error) {
        console.warn(`bad message from ${name}: ${(error as Error).message.split('\n')[0]}`)
      }
    })
    socket.on('error', () => {})
    socket.on('close', () => server.disconnect())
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
