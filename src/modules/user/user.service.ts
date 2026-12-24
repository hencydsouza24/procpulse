import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { openDb, type Db, type DbOptions } from '../db/db.service.ts'
import { ApiError } from '../errors/ApiError.ts'

export type Role = 'admin' | 'viewer'
export type User = { name: string; role: Role }

/** Password checks at one time. Each keeps a processor core busy, and Node has four threads for this and for files. */
const MAX_CHECKING = 2
const MAX_WAITING = 200

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>

export function createUserService(db: Db) {
  /** Password logins only: someone from the provider can have the same name. */
  const signOut = (name: string) => db.run('DELETE FROM sessions WHERE name = ? AND sso = 0', name)
  let checking = 0
  const waiting: { start(): void; refuse(error: ApiError): void }[] = []
  /** Newest first and the oldest refused, so a flood of guesses cannot hold up someone who signs in after it. */
  const inTurn = async <T>(check: () => Promise<T>) => {
    if (checking < MAX_CHECKING) checking++
    else await new Promise<void>((start, refuse) => {
      waiting.push({ start, refuse })
      if (waiting.length > MAX_WAITING) waiting.shift()!.refuse(new ApiError(503, 'too many people are signing in, try again'))
    })
    try {
      return await check()
    } finally {
      const next = waiting.pop()
      if (next) next.start()
      else checking--
    }
  }
  const byName = (name: string) => db.get('SELECT name, salt, hash, role FROM users WHERE name = ?', name)
  return {
    async find(name: string): Promise<User | undefined> {
      const row = await byName(name)
      return row && { name: row.name, role: row.role }
    },
    list: () => db.all<User>('SELECT name, role FROM users ORDER BY name'),
    async check(name: string, password: string): Promise<User | undefined> {
      const row = await byName(name)
      // Hash even for unknown names so timing does not reveal which names exist.
      const hash = await inTurn(() => derive(password, row ? Buffer.from(row.salt) : Buffer.alloc(16), 64))
      if (row && timingSafeEqual(hash, row.hash)) return { name: row.name, role: row.role }
    },
    /** Creates a user, or resets the password and role of an existing one. */
    async save(name: string, password: string, role: Role) {
      if (!/^[\w.-]{1,40}$/.test(name)) throw new ApiError(400, 'name: 1-40 letters, digits, dot, dash or underscore')
      if (password.length < 12) throw new ApiError(400, 'password: at least 12 characters')
      if (role !== 'admin' && role !== 'viewer') throw new ApiError(400, 'role: admin or viewer')
      const salt = randomBytes(16)
      await db.run(`INSERT INTO users (name, salt, hash, role) VALUES (?, ?, ?, ?)
        ON CONFLICT (name) DO UPDATE SET salt = excluded.salt, hash = excluded.hash, role = excluded.role`, name, salt, await derive(password, salt, 64), role)
      await signOut(name)
    },
    async remove(name: string) {
      await db.run('DELETE FROM users WHERE name = ?', name)
      await signOut(name)
    },
  }
}
export type Users = ReturnType<typeof createUserService>

/** For the command line, where no server is running. */
export async function addUser(options: DbOptions, name: string, password: string, role: Role) {
  const db = await openDb(options)
  try {
    await createUserService(db).save(name, password, role)
  } finally {
    await db.close()
  }
}
