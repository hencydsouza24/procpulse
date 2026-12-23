// API tokens, which AI agents use instead of a login.
import { createHash, randomBytes } from 'node:crypto'
import { ApiError } from '../errors/ApiError.ts'
import type { Store } from '../store/store.service.ts'
import type { Role } from '../user/user.service.ts'

export type Token = { id: number; name: string; role: Role }

const sha = (v: string) => createHash('sha256').update(v).digest('hex')

export function createTokenService({ db }: Store) {
  db.exec('CREATE TABLE IF NOT EXISTS api_tokens (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, role TEXT, hash TEXT UNIQUE, at INTEGER)')
  const byHash = db.prepare('SELECT id, name, role FROM api_tokens WHERE hash = ?')
  return {
    find: (secret: string) => byHash.get(sha(secret)) as Token | undefined,
    list: () => db.prepare('SELECT id, name, role, at FROM api_tokens ORDER BY id').all(),
    remove: (id: number) => void db.prepare('DELETE FROM api_tokens WHERE id = ?').run(id),
    create(input: any) {
      const name = String(input?.name ?? '').trim().slice(0, 60)
      const role = input?.role
      if (!name || (role !== 'admin' && role !== 'viewer')) throw new ApiError(400, 'give a name and a role, admin or viewer')
      const token = 'pp_' + randomBytes(24).toString('base64url')
      const added = db.prepare('INSERT INTO api_tokens (name, role, hash, at) VALUES (?, ?, ?, ?)').run(name, role, sha(token), Date.now())
      return { id: Number(added.lastInsertRowid), name, role, token }
    },
  }
}
export type TokenService = ReturnType<typeof createTokenService>
