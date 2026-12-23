import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import fixture from './fixtures/agent.json' with { type: 'json' }
import { connected, eventually } from './helpers.ts'

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

async function receiver(t: any) {
  const calls: any[] = []
  const state = { status: 200 }
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', chunk => (body += chunk))
    req.on('end', () => { calls.push({ ...JSON.parse(body), token: req.headers['x-token'] }); res.writeHead(state.status).end() })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections(); server.close() })
  return { calls, state, url: `http://127.0.0.1:${(server.address() as { port: number }).port}` }
}
const status = (value: string) => {
  const message = structuredClone(fixture.status) as any
  message.payload.data.process[0].status = value
  return message
}
const json = async (response: Promise<Response>) => (await response).json() as any

test('editing a rule keeps its secret destination unless a new one is given', { timeout: 20_000 }, async t => {
  const app = await connected(t)
  const hook = await receiver(t)
  const { id } = await json(app.post('/api/alerts', { name: 'old', type: 'process-down', webhook: hook.url, headers: { 'x-token': 'k' }, processes: ['worker'] }))
  assert.equal((await app.post('/api/alerts', { id, name: 'new', processes: [] })).status, 200)
  const rules = await app.read('/api/alerts')
  assert.deepEqual(rules.map((r: any) => [r.id, r.name, r.type, r.processes]), [[id, 'new', 'process-down', []]])
  app.agent.send(status('stopped'))
  await eventually(async () => hook.calls, c => c.length === 1)
  assert.match(hook.calls[0].text, /^new:/)
  assert.equal(hook.calls[0].token, 'k')
  assert.equal((await app.post('/api/alerts', { id, webhook: '' })).status, 400, 'nothing left to do')
  assert.equal((await app.post('/api/alerts', { id: 999, name: 'x' })).status, 404)
})

test('a paused rule stays silent until it is resumed', { timeout: 20_000 }, async t => {
  const app = await connected(t)
  const hook = await receiver(t)
  const { id } = await json(app.post('/api/alerts', { name: 'down', type: 'process-down', webhook: hook.url }))
  await app.post('/api/alerts/pause', { id, paused: true })
  app.agent.send(status('stopped'))
  await pause(700)
  assert.equal(hook.calls.length, 0)
  assert.equal((await app.read('/api/alerts'))[0].paused, true)
  await app.post('/api/alerts/pause', { id, paused: false })
  await eventually(async () => hook.calls, c => c.length === 1)
})

test('a rule can wait until the problem has lasted; a short blip is ignored', { timeout: 20_000 }, async t => {
  const app = await connected(t)
  const hook = await receiver(t)
  await app.post('/api/alerts', { name: 'down', type: 'process-down', webhook: hook.url, hold: 1 })
  app.agent.send(status('stopped'))
  await pause(500)
  app.agent.send(status('online'))
  await pause(900)
  assert.equal(hook.calls.length, 0)
  app.agent.send(status('stopped'))
  await eventually(async () => hook.calls, c => c.length === 1)
})

test('a test message reports whether it was accepted', { timeout: 20_000 }, async t => {
  const app = await connected(t)
  const hook = await receiver(t)
  const { id } = await json(app.post('/api/alerts', { name: 'down', type: 'process-down', webhook: hook.url }))
  assert.deepEqual(await json(app.post('/api/alerts/test', { id })), { ok: true })
  assert.match(hook.calls[0].text, /^Test from Procpulse/)
  hook.state.status = 403
  const refused = await json(app.post('/api/alerts/test', { id }))
  assert.equal(refused.ok, false)
  assert.match(refused.message, /webhook: HTTP 403/)
  assert.ok(!refused.message.includes(hook.url))
})

test('PagerDuty gets an incident, and it is resolved on recovery', { timeout: 20_000 }, async t => {
  const duty = await receiver(t)
  const app = await connected(t, { pagerDutyUrl: duty.url })
  await app.post('/api/alerts', { name: 'down', type: 'process-down', pagerduty: 'routing-secret', cooldown: 0 })
  assert.ok(!JSON.stringify(await app.read('/api/alerts')).includes('routing-secret'))
  app.agent.send(status('stopped'))
  await eventually(async () => duty.calls, c => c.length === 1)
  app.agent.send(status('online'))
  await eventually(async () => duty.calls, c => c.length === 2)
  const [open, close] = duty.calls
  assert.equal(open.routing_key, 'routing-secret')
  assert.deepEqual([open.event_action, close.event_action], ['trigger', 'resolve'])
  assert.equal(open.dedup_key, close.dedup_key)
  assert.match(open.payload.summary, /probe-app on web-1 is stopped/)
})
