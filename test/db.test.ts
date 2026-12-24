import { test } from 'node:test'
import assert from 'node:assert/strict'
import { connect, createServer, type Socket } from 'node:net'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { copyDatabase } from '../src/modules/db/copy.ts'
import { openDb } from '../src/modules/db/db.service.ts'
import { withEncryption } from '../src/modules/db/postgres.ts'
import { connected, emptyDb } from './helpers.ts'

const onlyPostgres = { skip: !process.env.TEST_DATABASE_URL && 'needs TEST_DATABASE_URL', timeout: 60_000 }

async function open(t: any) {
  const { db: options, drop } = await emptyDb()
  const db = await openDb(options)
  t.after(async () => { await db.close(); await drop() })
  return db
}

test('one bad row does not take the others with it', async t => {
  const db = await open(t)
  const salt = new Uint8Array(1)
  for (const [name, hash] of [['a', salt], ['b', null], ['c', salt]] as const) db.insert('users', { name, salt, hash, role: 'viewer' })
  await db.flush()
  assert.deepEqual((await db.all('SELECT name FROM users ORDER BY name')).map(r => r.name), ['a', 'c'])
})

test('numbers with the same key add up, within one write and across writes; a replaced row keeps the last', async t => {
  const db = await open(t)
  const key = { at: 60_000, server: 'web-1' }
  const numbers = { cpu: 1.5, memory: 2, disk: 3, n: 1 }
  db.add('host_minutes', key, numbers)
  db.add('host_minutes', key, numbers)
  await db.flush()
  db.add('host_minutes', key, numbers)
  for (const at of [1, 2]) db.replace('answered_by', { caller: 'a', host: 'h', service: 's' }, { at })
  await db.flush()
  assert.deepEqual({ ...await db.get('SELECT cpu, n FROM host_minutes') }, { cpu: 4.5, n: 3 })
  assert.equal((await db.get('SELECT at FROM answered_by')).at, 2)
})

test('a delete also reaches rows that were still waiting', async t => {
  const db = await open(t)
  db.insert('check_samples', { check_id: 1, at: 1, ok: 1, latency: 1 })
  await db.run('DELETE FROM check_samples WHERE check_id = ?', 1)
  await db.flush()
  assert.deepEqual(await db.all('SELECT * FROM check_samples'), [])
})

test('a Postgres address is encrypted over the internet unless it says otherwise', () => {
  const mode = (address: string) => new URL(withEncryption(address)).searchParams.get('sslmode')
  assert.equal(mode('postgres://u:p@db.example.com/x'), 'require')
  assert.equal(mode('postgres://u:p@db.example.com/x?sslmode=verify-full'), 'verify-full')
  assert.equal(mode('postgres://u:p@postgres:5432/x'), 'disable')
  assert.equal(mode('postgres://u:p@127.0.0.1/x'), 'disable')
})

test('while Postgres is unreachable reads say so and data waits; it is stored once Postgres is back', onlyPostgres, async t => {
  const { db, drop } = await emptyDb()
  const real = new URL(db.databaseUrl!)
  const sockets = new Set<Socket>()
  let isCut = false
  const proxy = createServer(socket => {
    if (isCut) return void socket.destroy()
    const upstream = connect(Number(real.port), real.hostname)
    for (const [from, to] of [[socket, upstream], [upstream, socket]]) {
      sockets.add(from)
      from.on('error', () => to.destroy()).on('close', () => { sockets.delete(from); to.destroy() }).pipe(to)
    }
  })
  await new Promise<void>(resolve => proxy.listen(0, '127.0.0.1', resolve))
  t.after(async () => { proxy.close(); await drop() })
  const through = new URL(real)
  through.port = String((proxy.address() as { port: number }).port)
  const app = await connected(t, { databaseUrl: through.href })

  isCut = true
  for (const s of sockets) s.destroy()
  app.agent.send({ channel: 'logs', payload: { process: { name: 'probe-app', pm_id: 0 }, log_type: 'out', data: 'said during the outage' } })
  await new Promise(resolve => setTimeout(resolve, 1000))
  assert.equal((await fetch(app.url + '/api/logs', { headers: { cookie: app.admin } })).status, 503)

  isCut = false
  let lines: any[] = []
  for (let i = 0; i < 50 && !lines.length; i++) {
    await new Promise(resolve => setTimeout(resolve, 200))
    const found = await app.read('/api/logs')
    if (Array.isArray(found)) lines = found
  }
  assert.deepEqual(lines.map(l => l.line), ['said during the outage'])
})

test('a SQLite file is copied into an empty Postgres, and new rows count on from it', onlyPostgres, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'procpulse-'))
  const { db: options, drop } = await emptyDb()
  t.after(async () => { rmSync(dir, { recursive: true }); await drop() })
  const path = join(dir, 'old.db')
  const old = await openDb({ dbPath: path })
  for (let i = 0; i < 3; i++) old.insert('logs', { at: 1000.5 + i, server: 's', process: 'p', pid: 0, stream: 'out', line: `line ${i}` })
  old.insert('users', { name: 'ann', salt: new Uint8Array([1, 2]), hash: new Uint8Array([3]), role: 'admin' })
  await old.close()

  assert.equal(await copyDatabase(path, options.databaseUrl!), 4)
  const db = await openDb(options)
  db.insert('logs', { at: 5, server: 's', process: 'p', pid: 0, stream: 'out', line: 'new' })
  await db.flush()
  assert.deepEqual((await db.all('SELECT id, line FROM logs ORDER BY id')).map(r => [r.id, r.line]), [[1, 'line 0'], [2, 'line 1'], [3, 'line 2'], [4, 'new']])
  assert.deepEqual([...(await db.get('SELECT salt FROM users')).salt], [1, 2])
  await db.close()
  await assert.rejects(copyDatabase(path, options.databaseUrl!), /already holds/)
})
