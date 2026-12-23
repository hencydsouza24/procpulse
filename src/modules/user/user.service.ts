import { DatabaseSync } from 'node:sqlite'
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { ApiError } from '../errors/ApiError.ts'

export type Role = 'admin' | 'viewer'
export type User = { name: string; role: Role }

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>

export function openUsers(path: string) {
  const db = new DatabaseSync(path)
  db.exec('CREATE TABLE IF NOT EXISTS users (name TEXT PRIMARY KEY, salt BLOB NOT NULL, hash BLOB NOT NULL, role TEXT NOT NULL)')
  const byName = db.prepare('SELECT name, salt, hash, role FROM users WHERE name = ?')
  return {
    find(name: string): User | undefined {
      const row = byName.get(name) as any
      return row && { name: row.name, role: row.role }
    },
    list: (): User[] => db.prepare('SELECT name, role FROM users ORDER BY name').all().map((r: any) => ({ name: r.name, role: r.role })),
    async check(name: string, password: string): Promise<User | undefined> {
      const row = byName.get(name) as any
      // Hash even for unknown names so timing does not reveal which names exist.
      const hash = await derive(password, row ? Buffer.from(row.salt) : Buffer.alloc(16), 64)
      if (row && timingSafeEqual(hash, row.hash)) return { name: row.name, role: row.role }
    },
    /** Creates a user, or resets the password and role of an existing one. */
    async save(name: string, password: string, role: Role) {
      if (!/^[\w.-]{1,40}$/.test(name)) throw new ApiError(400, 'name: 1-40 letters, digits, dot, dash or underscore')
      if (password.length < 12) throw new ApiError(400, 'password: at least 12 characters')
      if (role !== 'admin' && role !== 'viewer') throw new ApiError(400, 'role: admin or viewer')
      const salt = randomBytes(16)
      db.prepare('INSERT OR REPLACE INTO users (name, salt, hash, role) VALUES (?, ?, ?, ?)').run(name, salt, await derive(password, salt, 64), role)
    },
    remove: (name: string) => void db.prepare('DELETE FROM users WHERE name = ?').run(name),
    close: () => db.close(),
  }
}
export type Users = ReturnType<typeof openUsers>

/** For the command line, where no server is running. */
export async function addUser(path: string, name: string, password: string, role: Role) {
  const users = openUsers(path)
  try {
    await users.save(name, password, role)
  } finally {
    users.close()
  }
}
