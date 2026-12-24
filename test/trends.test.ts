import { test } from 'node:test'
import assert from 'node:assert/strict'
import { last } from '../src/config/ranges.ts'
import { openDb } from '../src/modules/db/db.service.ts'
import { createStore } from '../src/modules/store/store.service.ts'
import { connected, emptyDb, eventually, peer } from './helpers.ts'

async function openStore(t: any) {
  const { db: options, drop } = await emptyDb()
  const db = await openDb(options)
  const store = await createStore(db)
  t.after(async () => { await store.close(); await db.close(); await drop() })
  return store
}

test('history is thinned to a chart-sized number of points', async t => {
  const store = await openStore(t)
  const now = Date.now()
  for (let i = 0; i < 3000; i++) store.addSample('web-1', 0, 'api', { at: now - i * 1000, cpu: 1, memory: 1, restarts: 0, metrics: {} }, true)
  const points = await store.history('web-1', 0, 'api', last(3_600_000))
  assert.ok(points.length > 200 && points.length <= 361, String(points.length))
})

test('an app that was down half the time shows half uptime, and time without reports is unknown, not down', async t => {
  const store = await openStore(t)
  const now = Date.now()
  for (let i = 0; i < 100; i++) store.addSample('web-1', 0, 'api', { at: now - i * 10, cpu: 10, memory: 50, restarts: 0, metrics: {} }, i % 2 === 0)
  const [api] = (await store.trends(last(3_600_000))).processes
  assert.equal(api.uptime, 0.5)
  assert.equal(api.online.length, 60)
  assert.equal(api.online[0], null)
  assert.equal(api.cpu.findLast(v => v !== null), 10)
})

test('trends cover processes, host, exceptions and log volume', async t => {
  const app = await connected(t)
  const helper = await peer(t, app.url, { 'x-procpulse-role': 'helper' })
  helper.send({ type: 'host', cpu: 40, memoryUsed: 3, memoryTotal: 4, diskUsed: 1, diskTotal: 10 })
  const process = { name: 'probe-app', pm_id: 0 }
  app.agent.send({ channel: 'logs', payload: { process, log_type: 'err', data: 'bad' } })
  app.agent.send({ channel: 'logs', payload: { process, log_type: 'out', data: 'good' } })
  app.agent.send({ channel: 'process:exception', payload: { process, data: { message: 'boom', stack: 'Error: boom' } } })
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
  const trends = await eventually(() => app.read('/api/trends?range=1h'), r => r.hosts?.length === 1 && sum(r.err) === 1 && sum(r.exceptions) === 1)
  assert.equal(sum(trends.out), 1)
  assert.deepEqual([trends.hosts[0].cpu, trends.hosts[0].memory, trends.hosts[0].disk].map((v: any[]) => v.findLast(x => x !== null)), [40, 75, 10])
  assert.equal(trends.processes[0].name, 'probe-app')
  assert.equal(trends.at.length, 60)
})
