// The key pairs servers connect with.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { ApiError } from '../errors/ApiError.ts'
import type { Store } from '../store/store.service.ts'

const sha = (v: unknown) => createHash('sha256').update(String(v)).digest()

/** The pair from the environment always works, for any server. */
export function createKeyService({ db }: Store, root: { publicKey: string; secretKey: string }) {
  db.exec('CREATE TABLE IF NOT EXISTS server_keys (public TEXT PRIMARY KEY, hash BLOB, label TEXT, at INTEGER, server TEXT)')
  const secretOf = db.prepare('SELECT hash, server FROM server_keys WHERE public = ?')
  const isRoot = (publicKey: unknown, secretKey: unknown) =>
    timingSafeEqual(sha(publicKey), sha(root.publicKey)) && timingSafeEqual(sha(secretKey), sha(root.secretKey))

  return {
    list: () => db.prepare('SELECT public AS publicKey, label, at, server FROM server_keys ORDER BY at').all(),
    create(name: unknown) {
      const label = String(name ?? '').trim().slice(0, 60)
      if (!label) throw new ApiError(400, 'give the key a name')
      const publicKey = randomBytes(9).toString('base64url')
      const secretKey = randomBytes(24).toString('base64url')
      db.prepare('INSERT INTO server_keys (public, hash, label, at) VALUES (?, ?, ?, ?)').run(publicKey, sha(secretKey), label, Date.now())
      return { publicKey, secretKey, label }
    },
    remove: (publicKey: string) => void db.prepare('DELETE FROM server_keys WHERE public = ?').run(publicKey),
    /** A key belongs to the first server name that connects with it, so one server cannot pose as another. */
    check(publicKey: unknown, secretKey: unknown, server?: string) {
      if (isRoot(publicKey, secretKey)) return true
      const row = secretOf.get(String(publicKey)) as { hash: Uint8Array; server: string | null } | undefined
      if (!row || !timingSafeEqual(row.hash, sha(secretKey))) return false
      if (server === undefined) return true
      if (row.server === null) db.prepare('UPDATE server_keys SET server = ? WHERE public = ?').run(server, String(publicKey))
      return row.server === null || row.server === server
    },
  }
}
export type KeyService = ReturnType<typeof createKeyService>
