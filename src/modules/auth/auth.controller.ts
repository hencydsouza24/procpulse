import type { ServerResponse } from 'node:http'
import { ApiError } from '../errors/ApiError.ts'
import type { Context, PublicContext, Reply } from '../http/router.ts'
import type { Users } from '../user/user.service.ts'
import { SESSION_MS, type AuthService } from './auth.service.ts'
import type { Oidc } from './oidc.service.ts'

export function createAuthController({ auth, users, oidc, isHttps }: { auth: AuthService; users: Users; oidc?: Oidc; isHttps: boolean }) {
  const secure = isHttps ? '; Secure' : ''
  const cookie = (value: string, seconds: number) => ({ 'set-cookie': `session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${secure}` })
  const fail = (res: ServerResponse, code: number, message: string) => {
    res.writeHead(code, { 'content-type': 'text/html; charset=utf-8' }).end(`<p>${message}</p><p><a href="/">Back to Procpulse</a></p>`)
  }

  return {
    methods: async (): Promise<Reply> => [200, { sso: Boolean(oidc), password: (await users.list()).length > 0 }],
    me: ({ user }: Context): Reply => [200, user],
    async login({ req, body }: PublicContext): Promise<Reply> {
      if (typeof body?.name !== 'string' || typeof body?.password !== 'string') throw new ApiError(400, 'name and password required')
      const user = await auth.checkPassword(req.socket.remoteAddress, body.name, body.password)
      return [200, user, cookie(await auth.signIn(user.name), SESSION_MS / 1000)]
    },
    async logout({ req }: PublicContext): Promise<Reply> {
      await auth.signOut(req)
      return [200, {}, cookie('', 0)]
    },
    async ssoStart({ res }: PublicContext) {
      try {
        const flow = await oidc!.begin()
        // Lax, because the provider sends the browser back from another site.
        res.writeHead(302, { location: flow.url, 'set-cookie': `oidc=${flow.id}; Path=/api/oidc; HttpOnly; SameSite=Lax; Max-Age=600${secure}` }).end()
      } catch (error) {
        console.warn(`sign-in failed: ${(error as Error).message}`)
        fail(res, 502, 'Sign-in failed. Try again.')
      }
    },
    async ssoFinish({ req, res, url }: PublicContext) {
      try {
        const flowId = /(?:^|;\s*)oidc=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1] ?? ''
        const user = await oidc!.finish(flowId, url.search)
        if (user === 'denied') return fail(res, 403, 'This account is not allowed to use Procpulse.')
        res.writeHead(302, { location: '/', ...cookie(await auth.signIn(user.name, true), SESSION_MS / 1000) }).end()
      } catch (error) {
        console.warn(`sign-in failed: ${(error as Error).message}`)
        fail(res, 401, 'Sign-in failed. Try again.')
      }
    },
  }
}
