import { test } from 'node:test'
import assert from 'node:assert/strict'
import WebSocket from 'ws'
import { start } from '../src/app.ts'
import { boot, emptyDb, eventually } from './helpers.ts'

const connect = (url: string, pub: string, sec: string, name = 'web-2') => new Promise<WebSocket | undefined>(resolve => {
  const ws = new WebSocket(url.replace('http', 'ws') + '/agent', { headers: { 'x-km-public': pub, 'x-km-secret': sec, 'x-km-server': name } })
  ws.once('open', () => resolve(ws))
  ws.once('error', () => resolve(undefined))
})

test('a server key works until revoked, and the secret is shown only once', async t => {
  const app = await boot(t)
  assert.equal((await app.post('/api/keys', { label: 'web-2' }, app.viewer)).status, 403)
  const key = await (await app.post('/api/keys', { label: 'web-2' })).json() as any
  assert.ok(key.publicKey && key.secretKey)
  const listed = await app.read('/api/keys')
  assert.deepEqual(listed.map((k: any) => [k.publicKey, k.label]), [[key.publicKey, 'web-2']])
  assert.ok(!JSON.stringify(listed).includes(key.secretKey))
  assert.equal((await fetch(app.url + '/api/keys', { headers: { cookie: app.viewer } })).status, 403)

  const ws = await connect(app.url, key.publicKey, key.secretKey)
  assert.ok(ws)
  t.after(() => ws.terminate())
  assert.equal(await connect(app.url, key.publicKey, 'wrong'), undefined)
  // The key now belongs to web-2 and cannot speak for another server.
  assert.equal(await connect(app.url, key.publicKey, key.secretKey, 'db-1'), undefined)

  const closed = new Promise(resolve => ws.once('close', resolve))
  await fetch(app.url + '/api/keys', { method: 'DELETE', headers: { cookie: app.admin, 'content-type': 'application/json' }, body: JSON.stringify({ publicKey: key.publicKey }) })
  await closed
  assert.equal(await connect(app.url, key.publicKey, key.secretKey), undefined)
})

test('admins manage users; a changed or deleted user is signed out; you cannot remove yourself', async t => {
  const app = await boot(t)
  const remove = (name: string) => fetch(app.url + '/api/users', { method: 'DELETE', headers: { cookie: app.admin, 'content-type': 'application/json' }, body: JSON.stringify({ name }) })
  const me = async (cookie: string) => (await fetch(app.url + '/api/me', { headers: { cookie } })).status

  assert.equal((await app.post('/api/users', { name: 'eve', password: 'short', role: 'admin' })).status, 400)
  assert.equal((await app.post('/api/users', { name: 'guest', password: 'a new long password', role: 'viewer' })).status, 200)
  assert.equal(await me(app.viewer), 401)
  assert.equal((await remove('root')).status, 400)
  assert.equal((await app.post('/api/users', { name: 'root', password: 'a new long password', role: 'viewer' })).status, 400)
  assert.equal((await remove('guest')).status, 200)
  await eventually(() => app.read('/api/users'), u => u.length === 1)
})

test('the first admin comes from the environment, and never replaces a user', async t => {
  const { db, drop } = await emptyDb()
  t.after(drop)
  const signIn = async (adminPassword: string, password: string) => {
    const app = await start({ publicKey: 'pub', secretKey: 'sec', ...db, port: 0, adminPassword })
    const { status } = await fetch(`http://127.0.0.1:${app.port}/api/login`, { method: 'POST', body: JSON.stringify({ name: 'admin', password }) })
    await app.close()
    return status
  }
  assert.equal(await signIn('first long password', 'first long password'), 200)
  assert.equal(await signIn('other long password', 'other long password'), 401)
  assert.equal(await signIn('other long password', 'first long password'), 200)
})
