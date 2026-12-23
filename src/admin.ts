// Server keys and user management, so neither needs the shell.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { ApiHandler } from './api.ts'
import type { Store } from './store.ts'
import { addUser, openUsers } from './users.ts'

const sha = (v: string) => createHash('sha256').update(v).digest()

type Hooks = { dbPath: string; users: ReturnType<typeof openUsers>; signOut(name: string): void; disconnect(publicKey: string): void }

export function createAdmin({ db }: Store, { dbPath, users, signOut, disconnect }: Hooks) {
  db.exec('CREATE TABLE IF NOT EXISTS server_keys (public TEXT PRIMARY KEY, hash BLOB, label TEXT, at INTEGER, server TEXT)')
  const secretOf = db.prepare('SELECT hash, server FROM server_keys WHERE public = ?')

  const api: ApiHandler = async ({ method, path, user, body }) => {
    if (path !== '/api/keys' && !(path === '/api/users' && method !== 'GET')) return
    if (user.role !== 'admin') return [403, { msg: 'admins only' }]

    if (path === '/api/keys') {
      if (method === 'GET') return [200, db.prepare('SELECT public AS publicKey, label, at, server FROM server_keys ORDER BY at').all()]
      if (method === 'POST') {
        const label = String(body?.label ?? '').trim().slice(0, 60)
        if (!label) return [400, { msg: 'give the key a name' }]
        const publicKey = randomBytes(9).toString('base64url')
        const secretKey = randomBytes(24).toString('base64url')
        db.prepare('INSERT INTO server_keys (public, hash, label, at) VALUES (?, ?, ?, ?)').run(publicKey, sha(secretKey), label, Date.now())
        return [200, { publicKey, secretKey, label }]
      }
      if (method === 'DELETE') {
        db.prepare('DELETE FROM server_keys WHERE public = ?').run(String(body?.publicKey))
        disconnect(String(body?.publicKey))
        return [200, {}]
      }
      return
    }

    const name = String(body?.name ?? '')
    if (method === 'POST') {
      if (name === user.name && body?.role !== 'admin') return [400, { msg: 'you cannot remove your own admin role' }]
      try {
        await addUser(dbPath, name, String(body?.password ?? ''), body?.role)
      } catch (error) {
        return [400, { msg: (error as Error).message }]
      }
    } else if (method === 'DELETE') {
      if (name === user.name) return [400, { msg: 'you cannot delete yourself' }]
      users.db.prepare('DELETE FROM users WHERE name = ?').run(name)
    } else return
    signOut(name)
    return [200, {}]
  }

  return {
    api,
    /** A key belongs to the first server name that connects with it, so one server cannot pose as another. */
    check(publicKey: string, secretKey: string, server?: string) {
      const row = secretOf.get(publicKey) as { hash: Uint8Array; server: string | null } | undefined
      if (!row || !timingSafeEqual(row.hash, sha(secretKey))) return false
      if (server === undefined) return true
      if (row.server === null) db.prepare('UPDATE server_keys SET server = ? WHERE public = ?').run(server, publicKey)
      return row.server === null || row.server === server
    },
  }
}
