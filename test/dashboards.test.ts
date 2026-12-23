import { test } from 'node:test'
import assert from 'node:assert/strict'
import { connected, eventually } from './helpers.ts'
import fixture from './fixtures/agent.json' with { type: 'json' }

const target = { server: 'web-1', id: 0, name: 'probe-app' }

test('a saved dashboard returns each series on one shared time axis', { timeout: 20_000 }, async t => {
  const app = await connected(t)
  const charts = [
    { title: 'Memory', kind: 'area', metric: 'memory', targets: [target, { server: 'web-1', id: 9, name: 'gone' }] },
    { title: 'Restarts', kind: 'line', metric: 'restarts', targets: [target] },
  ]
  const { id } = await (await app.post('/api/dashboards', { name: 'Main', charts })).json() as any
  assert.deepEqual((await app.read('/api/dashboards')).map((d: any) => [d.id, d.name]), [[id, 'Main']])
  const data = await eventually(() => app.read(`/api/dashboard?id=${id}&range=1h`), d => d.charts[0].series[0].some((v: any) => v !== null))
  const [memory, restarts] = data.charts
  assert.equal(memory.series.length, 2)
  assert.equal(memory.series[0].length, data.at.length)
  assert.equal(memory.series[0].findLast((v: any) => v !== null), (fixture.status as any).payload.data.process[0].memory)
  assert.ok(memory.series[1].every((v: any) => v === null))
  assert.equal(restarts.series[0].findLast((v: any) => v !== null), (fixture.status as any).payload.data.process[0].restart_time)
})

test('custom metrics can be charted', { timeout: 20_000 }, async t => {
  const app = await connected(t)
  const message = structuredClone(fixture.status) as any
  Object.assign(message.payload.data.process[0], { pm_id: 1, axm_monitor: { 'Queue depth': { value: 42 } } })
  app.agent.send(message)
  const charts = [{ title: 'Queue', kind: 'line', metric: 'custom:Queue depth', targets: [{ ...target, id: 1 }] }]
  const { id } = await (await app.post('/api/dashboards', { name: 'Queues', charts })).json() as any
  await eventually(() => app.read(`/api/dashboard?id=${id}`), d => d.charts[0].series[0].includes(42))
})

test('dashboards are shared, edited in place, and only admins change them', { timeout: 20_000 }, async t => {
  const app = await connected(t)
  const charts = [{ title: 'CPU', kind: 'line', metric: 'cpu', targets: [target] }]
  const { id } = await (await app.post('/api/dashboards', { name: 'A', charts })).json() as any
  await app.post('/api/dashboards', { id, name: 'B', charts: [] })
  const seen = await (await fetch(app.url + '/api/dashboards', { headers: { cookie: app.viewer } })).json() as any
  assert.deepEqual(seen.map((d: any) => [d.name, d.charts.length]), [['B', 0]])
  assert.equal((await app.post('/api/dashboards', { name: 'C', charts }, app.viewer)).status, 403)
  const refused = async (body: unknown) => assert.equal((await app.post('/api/dashboards', body)).status, 400)
  await refused({ name: '', charts })
  await refused({ name: 'x', charts: [{ ...charts[0], metric: 'password' }] })
  await refused({ name: 'x', charts: [{ ...charts[0], targets: Array(6).fill(target) }] })
  await fetch(app.url + '/api/dashboards', { method: 'DELETE', headers: { cookie: app.admin, 'content-type': 'application/json' }, body: JSON.stringify({ id }) })
  assert.deepEqual(await app.read('/api/dashboards'), [])
  assert.equal((await fetch(app.url + `/api/dashboard?id=${id}`, { headers: { cookie: app.admin } })).status, 404)
})
