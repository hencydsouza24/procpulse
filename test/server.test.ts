import { test } from 'node:test'
import assert from 'node:assert/strict'
import WebSocket from 'ws'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { start } from '../src/server.ts'
import { addUser } from '../src/users.ts'
import fixture from './fixtures/agent.json' with { type: 'json' }

const keys = { publicKey: 'pub', secretKey: 'sec' }

const password = 'correct horse battery'
async function boot(t: any) {
  const dir = mkdtempSync(join(tmpdir(), 'procpulse-'))
  const dbPath = join(dir, 'test.db')
  await addUser(dbPath, 'root', password, 'admin')
  await addUser(dbPath, 'guest', password, 'viewer')
  const app = await start({ ...keys, dbPath, port: 0 })
  t.after(async () => { await app.close(); rmSync(dir, { recursive: true }) })
  const url = `http://127.0.0.1:${app.port}`
  cookies.set(url, (await login(url, 'root')).headers.get('set-cookie')!.split(';')[0])
  return { url }
}
const cookies = new Map<string, string>()
const login = (url: string, name: string, pass = password) =>
  fetch(url + '/api/login', { method: 'POST', body: JSON.stringify({ name, password: pass }) })
const get = (url: string, path: string, cookie = '') => fetch(url + path, { headers: { cookie } })
const verify = (url: string, private_id: string) =>
  fetch(url + '/api/node/verifyPM2', { method: 'POST', body: JSON.stringify({ public_id: 'pub', private_id }) })
const servers = async (url: string): Promise<any[]> => (await get(url, '/api/servers', cookies.get(url))).json() as any
async function until(url: string, ok: (s: any[]) => boolean) {
  for (let i = 0; i < 100; i++) {
    const s = await servers(url)
    if (ok(s)) return s
    await new Promise(r => setTimeout(r, 10))
  }
  assert.fail('condition not reached: ' + JSON.stringify(await servers(url)))
}
async function agent(url: string, secret = 'sec') {
  const body: any = await (await verify(url, 'sec')).json()
  const ws = new WebSocket(body.endpoints.ws, { headers: { 'x-km-public': 'pub', 'x-km-secret': secret, 'x-km-server': 'web-1' } })
  await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej) })
  return ws
}

test('wrong key is rejected at verify and at websocket', async t => {
  const { url } = await boot(t)
  assert.equal((await verify(url, 'nope')).status, 401)
  await assert.rejects(agent(url, 'nope'))
})

test('recorded agent status appears in the server list, patches update it, disconnect marks offline', async t => {
  const { url } = await boot(t)
  const ws = await agent(url)
  ws.send(JSON.stringify(fixture.status))
  const [s] = await until(url, s => s[0]?.processes.length === 1)
  assert.equal(s.name, 'web-1')
  assert.equal(s.online, true)
  assert.deepEqual([s.processes[0].name, s.processes[0].status, s.processes[0].restarts], ['probe-app', 'online', 0])

  ws.send(JSON.stringify({ channel: 'status:patch', payload: [{ op: 'replace', path: '/data/process/0/memory', value: 123 }] }))
  await until(url, s => s[0].processes[0].memory === 123)

  ws.close()
  await until(url, s => s[0].online === false)
})

test('malformed messages do not crash the server', async t => {
  const { url } = await boot(t)
  const ws = await agent(url)
  for (const bad of ['not json', 'null', '{"channel":"status"}', '{"channel":"status:patch","payload":[{"op":"replace","path":"/nope/x","value":1}]}']) ws.send(bad)
  ws.send(JSON.stringify(fixture.status))
  await until(url, s => s[0]?.processes.length === 1)
})

test('data needs a login; a viewer cannot reach admin actions; logout ends the session', async t => {
  const { url } = await boot(t)
  assert.equal((await get(url, '/api/servers')).status, 401)
  assert.equal((await get(url, '/api/users')).status, 401)

  const res = await login(url, 'guest')
  const setCookie = res.headers.get('set-cookie')!
  assert.match(setCookie, /HttpOnly/)
  assert.match(setCookie, /SameSite=Strict/)
  const cookie = setCookie.split(';')[0]
  assert.equal((await get(url, '/api/servers', cookie)).status, 200)
  assert.equal((await get(url, '/api/users', cookie)).status, 403)
  assert.equal((await get(url, '/api/users', cookies.get(url))).status, 200)

  await fetch(url + '/api/logout', { method: 'POST', headers: { cookie } })
  assert.equal((await get(url, '/api/servers', cookie)).status, 401)
})

test('wrong password fails, and repeated failures lock the account out', async t => {
  const { url } = await boot(t)
  for (let i = 0; i < 5; i++) assert.equal((await login(url, 'guest', 'wrong password!!')).status, 401)
  assert.equal((await login(url, 'guest')).status, 429)
})

test('an empty public URL still gives the agent a full websocket address', async t => {
  const app = await start({ ...keys, dbPath: ':memory:', publicUrl: '', port: 0 })
  t.after(() => app.close())
  const body: any = await (await verify(`http://127.0.0.1:${app.port}`, 'sec')).json()
  assert.equal(body.endpoints.ws, `ws://127.0.0.1:${app.port}/agent`)
})
