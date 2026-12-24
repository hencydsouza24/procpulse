// API tokens, which AI agents use instead of a login.
import { createHash, randomBytes } from 'node:crypto'
import { ApiError } from '../errors/ApiError.ts'
import type { Db } from '../db/db.service.ts'
import type { Role } from '../user/user.service.ts'

export type Token = { id: number; name: string; role: Role }

const sha = (v: string) => createHash('sha256').update(v).digest('hex')

export function createTokenService(db: Db) {
  return {
    find: (secret: string) => db.get<Token>('SELECT id, name, role FROM api_tokens WHERE hash = ?', sha(secret)),
    list: () => db.all('SELECT id, name, role, at FROM api_tokens ORDER BY id'),
    remove: (id: number) => db.run('DELETE FROM api_tokens WHERE id = ?', id),
    async create(input: any) {
      const name = String(input?.name ?? '').trim().slice(0, 60)
      const role = input?.role
      if (!name || (role !== 'admin' && role !== 'viewer')) throw new ApiError(400, 'give a name and a role, admin or viewer')
      const token = 'pp_' + randomBytes(24).toString('base64url')
      const added = await db.get<{ id: number }>('INSERT INTO api_tokens (name, role, hash, at) VALUES (?, ?, ?, ?) RETURNING id', name, role, sha(token), Date.now())
      return { id: added!.id, name, role, token }
    },
  }
}
export type TokenService = ReturnType<typeof createTokenService>
