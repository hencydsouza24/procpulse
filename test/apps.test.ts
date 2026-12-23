import { test } from 'node:test'
import assert from 'node:assert/strict'
import { connected, eventually, peer } from './helpers.ts'
import fixture from './fixtures/agent.json' with { type: 'json' }

/** What the agent reports, with some fields of its one process changed. */
function status(changes: object, metrics: Record<string, number> = {}) {
  const message: any = structuredClone(fixture.status)
  const process = message.payload.data.process[0]
  Object.assign(process, changes)
  for (const [name, value] of Object.entries(metrics)) process.axm_monitor[name] = { value, unit: name === 'HTTP' ? 'req/min' : 'ms' }
  return message
}

test('one app on two servers is one row, with its instances, traffic and errors merged', async t => {
  const app = await connected(t)
  const second = await peer(t, app.url, { 'x-km-server': 'web-2' })
  const versioning = { branch: 'main', revision: 'a'.repeat(40), unstaged: false, url: 'https://user:hidden-token@git.example.com/api.git' }
  app.agent.send(status({ cpu: 10, memory: 100, node_env: 'production', versioning }, { HTTP: 0.5, 'HTTP Mean Latency': 100, 'Event Loop Latency': 1 }))
  second.send(status({ cpu: 20, memory: 200, node_env: 'production', versioning }, { HTTP: 0.17, 'HTTP Mean Latency': 20, 'Event Loop Latency': 5 }))
  app.agent.send({ ...fixture.exception, payload: { ...fixture.exception.payload, at: Date.now() } })

  const [row, ...others] = await eventually(() => app.read('/api/apps'), a => a[0]?.instances.length === 2 && a[0].requests > 0 && a[0].errors.hour === 1)
  assert.equal(others.length, 0)
  assert.equal(row.name, 'probe-app')
  assert.deepEqual(row.instances.map((i: any) => [i.server, i.id, i.status]), [['web-1', 0, 'online'], ['web-2', 0, 'online']])
  // PM2 says 0.5 and 0.17 req/min, but counts per second.
  assert.equal(row.requests, 40.2)
  // 30 requests at 100 ms and 10.2 at 20 ms: the busy instance weighs more.
  assert.equal(Math.round(row.latency), 80)
  assert.deepEqual([row.cpu, row.memory, row.eventLoop], [30, 300, 5])
  assert.deepEqual(row.errors, { hour: 1, day: 1, week: 1 })
  assert.deepEqual(row.environments, ['production'])
  assert.deepEqual(row.versions, [{ branch: 'main', revision: 'a'.repeat(40), hasChanges: false }])
  assert.ok(!JSON.stringify([row, await app.read('/api/servers')]).includes('hidden-token'))

  const detail = await app.read('/api/app?name=probe-app&range=1h')
  assert.deepEqual(detail.shown.map((s: any) => s.server), ['web-1', 'web-2'])
  assert.equal(detail.metrics.cpu.length, 2)
  assert.ok(detail.metrics.cpu[1].some((v: number | null) => v !== null))
  assert.ok('custom:Heap Usage' in detail.metrics)
  const one = await app.read('/api/app?name=probe-app&range=1h&instances=' + encodeURIComponent(encodeURIComponent('web-2/0')))
  assert.deepEqual(one.shown.map((s: any) => s.server), ['web-2'])
  assert.equal((await fetch(app.url + '/api/app?name=nope', { headers: { cookie: app.admin } })).status, 404)
})

test('charts can show any stretch of time', async t => {
  const app = await connected(t)
  const now = Date.now()
  const count = async (query: string) => (await app.read('/api/process?server=web-1&id=0&' + query)).history.length
  assert.equal(await count(`from=${now - 600_000}&to=${now + 5000}`), 1)
  assert.equal(await count(`from=${now - 900_000}&to=${now - 600_000}`), 0)
  assert.equal(await count('range=6h'), 1)
  assert.equal(await count('range=14d'), 1)

  const earlier = await app.read(`/api/trends?from=${now - 7_200_000}&to=${now - 3_600_000}`)
  assert.equal(earlier.at.length, 60)
  assert.ok(earlier.at.at(-1) <= now - 3_600_000)
  assert.equal(earlier.processes.length, 0)

  for (const query of ['from=5&to=2', 'from=abc&to=def', `from=${now - 1000}`, `from=1&to=${now}`]) {
    const response = await fetch(app.url + '/api/trends?' + query, { headers: { cookie: app.admin } })
    assert.equal(response.status, 400, query)
  }
})

test('an admin removes a server that is gone, with or without its history', async t => {
  const app = await connected(t)
  const remove = (body: object, cookie = app.admin) =>
    fetch(app.url + '/api/servers', { method: 'DELETE', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  app.agent.send({ channel: 'logs', payload: { process: { pm_id: 0, name: 'probe-app' }, data: 'hello', log_type: 'out' } })
  await eventually(() => app.read('/api/logs'), l => l.length === 1)

  assert.equal((await remove({ name: 'web-1' }, app.viewer)).status, 403)
  assert.equal((await remove({ name: 'web-1' })).status, 409)
  assert.equal((await remove({ name: 'nope' })).status, 404)

  app.agent.close()
  await eventually(() => app.read('/api/servers'), s => !s[0].online)
  assert.equal((await remove({ name: 'web-1' })).status, 200)
  assert.deepEqual(await app.read('/api/servers'), [])
  assert.equal((await app.read('/api/logs')).length, 1)

  const again = await peer(t, app.url)
  again.send(fixture.status)
  await eventually(() => app.read('/api/servers'), s => s.length === 1)
  again.close()
  await eventually(() => app.read('/api/servers'), s => !s[0].online)
  assert.equal((await remove({ name: 'web-1', deleteHistory: true })).status, 200)
  assert.deepEqual(await app.read('/api/logs'), [])
  assert.deepEqual((await app.read('/api/trends')).processes, [])
})
