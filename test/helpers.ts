import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import pg from 'pg'
import WebSocket from 'ws'
import { start, type Options } from '../src/app.ts'
import type { DbOptions } from '../src/modules/db/db.service.ts'
import { addUser } from '../src/modules/user/user.service.ts'
import fixture from './fixtures/agent.json' with { type: 'json' }

const password = 'correct horse battery'

/** An empty database: SQLite, or Postgres when TEST_DATABASE_URL names a server to create it on. Call drop once nothing uses it. */
export async function emptyDb(): Promise<{ db: DbOptions; drop(): Promise<void> }> {
  const server = process.env.TEST_DATABASE_URL
  if (!server) {
    const dir = mkdtempSync(join(tmpdir(), 'procpulse-'))
    return { db: { dbPath: join(dir, 'test.db') }, drop: async () => rmSync(dir, { recursive: true }) }
  }
  const name = 'pp_' + randomBytes(6).toString('hex')
  const ask = async (sql: string) => {
    const client = new pg.Client({ connectionString: server })
    await client.connect()
    await client.query(sql).finally(() => client.end())
  }
  await ask(`CREATE DATABASE ${name} TEMPLATE template0`)
  const url = new URL(server)
  url.pathname = name
  return { db: { databaseUrl: url.href, dbPath: '' }, drop: () => ask(`DROP DATABASE ${name} WITH (FORCE)`) }
}

export async function boot(t: any, options: Partial<Options> = {}) {
  const { db, drop } = await emptyDb()
  const all = { publicKey: 'pub', secretKey: 'sec', ...db, port: 0, ...options }
  await addUser(all, 'root', password, 'admin')
  await addUser(all, 'guest', password, 'viewer')
  const app = await start(all)
  t.after(async () => { await app.close(); await drop() })
  const url = `http://127.0.0.1:${app.port}`
  const signIn = async (name: string) =>
    (await fetch(url + '/api/login', { method: 'POST', body: JSON.stringify({ name, password }) })).headers.get('set-cookie')!.split(';')[0]
  const admin = await signIn('root')
  const viewer = await signIn('guest')
  const read = async (path: string) => (await fetch(url + path, { headers: { cookie: admin } })).json() as any
  const post = (path: string, body: unknown, cookie = admin, type = 'application/json') =>
    fetch(url + path, { method: 'POST', headers: { cookie, 'content-type': type }, body: JSON.stringify(body) })
  return { url, db, admin, viewer, read, post }
}

/** A socket that records what the server sends and lets the test answer it. */
export async function peer(t: any, url: string, extra: Record<string, string> = {}) {
  const ws = new WebSocket(url.replace('http', 'ws') + '/agent', { headers: { 'x-km-public': 'pub', 'x-km-secret': 'sec', 'x-km-server': 'web-1', ...extra } })
  const received: any[] = []
  let answer = (_message: any): unknown => undefined
  ws.on('message', raw => {
    const message = JSON.parse(raw.toString())
    received.push(message)
    const reply = answer(message)
    if (reply) ws.send(JSON.stringify(reply))
  })
  await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject) })
  t.after(() => ws.terminate())
  return { received, close: () => ws.close(), send: (m: unknown) => ws.send(JSON.stringify(m)), respond: (fn: typeof answer) => { answer = fn } }
}

export async function eventually<T>(read: () => Promise<T>, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 200; i++) {
    const value = await read()
    if (ok(value)) return value
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  assert.fail('condition not reached: ' + JSON.stringify(await read()))
}

export async function connected(t: any, options: Partial<Options> = {}) {
  const app = await boot(t, options)
  const agent = await peer(t, app.url)
  agent.send(fixture.status)
  await eventually(() => app.read('/api/servers'), s => s[0]?.processes.length === 1)
  return { ...app, agent }
}
