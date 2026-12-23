import { test } from 'node:test'
import assert from 'node:assert/strict'
import WebSocket from 'ws'
import { start } from '../src/server.ts'
import fixture from './fixtures/agent.json' with { type: 'json' }

const keys = { publicKey: 'pub', secretKey: 'sec' }

async function boot(t: any) {
  const app = await start({ ...keys, port: 0 })
  t.after(() => app.close())
  return { url: `http://127.0.0.1:${app.port}` }
}
const verify = (url: string, private_id: string) =>
  fetch(url + '/api/node/verifyPM2', { method: 'POST', body: JSON.stringify({ public_id: 'pub', private_id }) })
const servers = async (url: string): Promise<any[]> => (await fetch(url + '/api/servers')).json() as any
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
