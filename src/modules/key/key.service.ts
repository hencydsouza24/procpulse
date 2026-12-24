// The key pairs servers connect with.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { ApiError } from '../errors/ApiError.ts'
import type { Db } from '../db/db.service.ts'

const sha = (v: unknown) => createHash('sha256').update(String(v)).digest()

/** The pair from the environment always works, for any server. */
export function createKeyService(db: Db, root: { publicKey: string; secretKey: string }) {
  const isRoot = (publicKey: unknown, secretKey: unknown) =>
    timingSafeEqual(sha(publicKey), sha(root.publicKey)) && timingSafeEqual(sha(secretKey), sha(root.secretKey))

  return {
    list: () => db.all('SELECT public AS publicKey, label, at, server FROM server_keys ORDER BY at'),
    async create(name: unknown) {
      const label = String(name ?? '').trim().slice(0, 60)
      if (!label) throw new ApiError(400, 'give the key a name')
      const publicKey = randomBytes(9).toString('base64url')
      const secretKey = randomBytes(24).toString('base64url')
      await db.run('INSERT INTO server_keys (public, hash, label, at) VALUES (?, ?, ?, ?)', publicKey, sha(secretKey), label, Date.now())
      return { publicKey, secretKey, label }
    },
    remove: (publicKey: string) => db.run('DELETE FROM server_keys WHERE public = ?', publicKey),
    /** A key belongs to the first server name that connects with it, so one server cannot pose as another. */
    async check(publicKey: unknown, secretKey: unknown, server?: string) {
      if (isRoot(publicKey, secretKey)) return true
      const row = await db.get<{ hash: Uint8Array; server: string | null }>('SELECT hash, server FROM server_keys WHERE public = ?', String(publicKey))
      if (!row || !timingSafeEqual(row.hash, sha(secretKey))) return false
      if (server === undefined) return true
      // Only the first of two servers that arrive together gets it.
      if (row.server === null) return await db.run('UPDATE server_keys SET server = ? WHERE public = ? AND server IS NULL', server, String(publicKey)) === 1
      return row.server === server
    },
  }
}
export type KeyService = ReturnType<typeof createKeyService>
