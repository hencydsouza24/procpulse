// Sessions and the limit on password guesses.
import { createHash, randomBytes } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Db } from '../db/db.service.ts'
import { ApiError } from '../errors/ApiError.ts'
import type { Role, User, Users } from '../user/user.service.ts'

export const SESSION_MS = 7 * 24 * 60 * 60 * 1000
const LOCK_MS = 15 * 60 * 1000
const MAX_FAILURES = 5

const sessionId = (req: IncomingMessage) => /(?:^|;\s*)session=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1] ?? ''
const sha = (v: string) => createHash('sha256').update(v).digest('hex')

/** `ssoRole` says what someone from the provider may do now. Roles are never stored, so a change counts at once for open sessions. */
export function createAuthService(db: Db, users: Users, ssoRole: (name: string) => Role | undefined) {
  // shortcut: lockouts live in memory, a restart clears them.
  const failures = new Map<string, { count: number; until: number }>()

  return {
    async currentUser(req: IncomingMessage): Promise<User | undefined> {
      const id = sessionId(req)
      const session = id && await db.get<{ name: string; sso: number; role: Role | null }>(`SELECT s.name, s.sso, u.role FROM sessions s
        LEFT JOIN users u ON u.name = s.name WHERE s.hash = ? AND s.expires > ?`, sha(id), Date.now())
      if (!session) return
      const role = session.sso ? ssoRole(session.name) : session.role
      return role ? { name: session.name, role } : undefined
    },
    /** Returns the new session's id. */
    async signIn(name: string, isSso = false) {
      const id = randomBytes(32).toString('base64url')
      await db.run('DELETE FROM sessions WHERE expires <= ?', Date.now())
      await db.run('INSERT INTO sessions (hash, name, sso, expires) VALUES (?, ?, ?, ?)', sha(id), name, Number(isSso), Date.now() + SESSION_MS)
      return id
    },
    signOut: (req: IncomingMessage) => db.run('DELETE FROM sessions WHERE hash = ?', sha(sessionId(req))),

    async checkPassword(address: string | undefined, name: string, password: string) {
      const key = `${address} ${name.slice(0, 40)}`
      const previous = failures.get(key)
      const attempt = previous && previous.until > Date.now() ? previous : { count: 0, until: 0 }
      if (attempt.count >= MAX_FAILURES) throw new ApiError(429, 'too many attempts, try again in 15 minutes')
      // Counted before the slow hash so parallel guesses cannot slip past the limit.
      failures.set(key, { count: attempt.count + 1, until: Date.now() + LOCK_MS })
      const user = await users.check(name, password).catch(error => {
        // Never checked, so it was no guess. Lowered and not reset, because others may be counted meanwhile.
        const counted = failures.get(key)
        if (counted) counted.count--
        throw error
      })
      if (!user) throw new ApiError(401, 'wrong name or password')
      failures.delete(key)
      return user
    },
  }
}
export type AuthService = ReturnType<typeof createAuthService>
