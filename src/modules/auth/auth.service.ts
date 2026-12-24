// Sessions and the limit on password guesses.
import { randomBytes } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { ApiError } from '../errors/ApiError.ts'
import type { Role, User, Users } from '../user/user.service.ts'

export const SESSION_MS = 7 * 24 * 60 * 60 * 1000
const LOCK_MS = 15 * 60 * 1000
const MAX_FAILURES = 5

const sessionId = (req: IncomingMessage) => /(?:^|;\s*)session=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1] ?? ''

export function createAuthService(users: Users) {
  // shortcut: sessions and lockouts live in memory, a restart signs everyone out.
  // A role is stored only for provider sign-ins; local users are looked up on each request.
  const sessions = new Map<string, { name: string; expires: number; role?: Role }>()
  const failures = new Map<string, { count: number; until: number }>()

  return {
    async currentUser(req: IncomingMessage): Promise<User | undefined> {
      const session = sessions.get(sessionId(req))
      if (!session || session.expires <= Date.now()) return
      return session.role ? { name: session.name, role: session.role } : users.find(session.name)
    },
    /** Returns the new session's id. */
    signIn(name: string, role?: Role) {
      const id = randomBytes(32).toString('base64url')
      sessions.set(id, { name, role, expires: Date.now() + SESSION_MS })
      return id
    },
    signOut: (req: IncomingMessage) => void sessions.delete(sessionId(req)),
    /** Password logins only: provider sessions carry their own role and are not local users. */
    signOutUser: (name: string) => sessions.forEach((s, id) => { if (s.name === name && !s.role) sessions.delete(id) }),

    async checkPassword(address: string | undefined, name: string, password: string) {
      const key = `${address} ${name.slice(0, 40)}`
      const previous = failures.get(key)
      const attempt = previous && previous.until > Date.now() ? previous : { count: 0, until: 0 }
      if (attempt.count >= MAX_FAILURES) throw new ApiError(429, 'too many attempts, try again in 15 minutes')
      // Counted before the slow hash so parallel guesses cannot slip past the limit.
      failures.set(key, { count: attempt.count + 1, until: Date.now() + LOCK_MS })
      const user = await users.check(name, password)
      if (!user) throw new ApiError(401, 'wrong name or password')
      failures.delete(key)
      return user
    },
  }
}
export type AuthService = ReturnType<typeof createAuthService>
