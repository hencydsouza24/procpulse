// Matches "METHOD /path" to a controller, after checking who is asking.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { RANGES } from '../../config/ranges.ts'
import { ApiError } from '../errors/ApiError.ts'
import type { User } from '../user/user.service.ts'

export type PublicContext = {
  req: IncomingMessage; res: ServerResponse; url: URL
  /** Parsed JSON, or undefined when there was none. Never trust its shape. */
  body: any
  text(name: string): string | undefined
  number(name: string): number | undefined
  /** The asked time range in milliseconds. */
  range(fallback?: string): number
}
export type Context = PublicContext & { user: User }
/** Nothing means the controller answered by itself. */
export type Reply = [status: number, body: unknown, headers?: Record<string, string>] | void
export type Handler<C = Context> = (ctx: C) => Reply | Promise<Reply>
export type Routes<C = Context> = Record<string, Handler<C>>

export const adminOnly = (handler: Handler): Handler => ctx => {
  if (ctx.user.role !== 'admin') throw new ApiError(403, 'admins only')
  return handler(ctx)
}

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

export function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers }).end(JSON.stringify(body))
}

type Tables = { open: Routes<PublicContext>; api: Routes; currentUser(req: IncomingMessage): User | undefined }

/** Resolves to false when the address is not an API one. */
export function createRouter({ open, api, currentUser }: Tables) {
  const answer = async (req: IncomingMessage, res: ServerResponse, url: URL): Promise<Reply> => {
    const text = (name: string) => url.searchParams.get(name) ?? undefined
    const isRead = req.method === 'GET'
    const context = async (): Promise<PublicContext> => ({
      req, res, url, text,
      body: isRead ? undefined : await readJson(req),
      number: name => (text(name) === undefined ? undefined : Number(text(name))),
      range: (fallback = '1h') => RANGES[Object.hasOwn(RANGES, text('range') ?? '') ? text('range')! : fallback],
    })
    const route = `${req.method} ${url.pathname}`
    if (open[route]) return open[route](await context())

    const user = currentUser(req)
    if (!user) throw new ApiError(401, 'login required')
    // Every change needs an admin, so a new route is safe even when it forgets to say so.
    if (!isRead) {
      if (user.role !== 'admin') throw new ApiError(403, 'admins only')
      // Other sites on the same domain can send cookies, but cannot send JSON without permission.
      if (!req.headers['content-type']?.startsWith('application/json')) throw new ApiError(415, 'send JSON')
    }
    if (!api[route]) throw new ApiError(404, 'not found')
    return api[route]({ ...(await context()), user })
  }

  return async (req: IncomingMessage, res: ServerResponse, url: URL) => {
    if (!url.pathname.startsWith('/api/')) return false
    try {
      const reply = await answer(req, res, url)
      if (reply) sendJson(res, ...reply)
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
      sendJson(res, error.status, { msg: error.message })
    }
    return true
  }
}
