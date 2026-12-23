import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boot } from './helpers.ts'

const attributes = (values: Record<string, string | number>) =>
  Object.entries(values).map(([key, v]) => ({ key, value: typeof v === 'number' ? { intValue: v } : { stringValue: v } }))
const nanos = (ms: number) => `${ms}000000`
const point = (values: object, start: number, labels = {}) => ({ attributes: attributes(labels), startTimeUnixNano: nanos(start), timeUnixNano: nanos(Date.now()), ...values })
const gauge = (name: string, unit: string, ...dataPoints: object[]) => ({ name, unit, gauge: { dataPoints } })
const counter = (name: string, unit: string, ...dataPoints: object[]) => ({ name, unit, sum: { aggregationTemporality: 2, isMonotonic: true, dataPoints } })
const send = (url: string, metrics: object[], { pid = 1, headers = { 'x-km-public': 'pub', 'x-km-secret': 'sec' } as Record<string, string> } = {}) =>
  fetch(url + '/v1/metrics', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ resourceMetrics: [{ resource: { attributes: attributes({ 'service.name': 'shop', 'process.pid': pid }) }, scopeMetrics: [{ metrics }] }] }) })
/** Everything one series recorded, added up, so a test may run across the turn of a minute. */
const total = async (app: any, name: string, labels = '') => {
  const { series } = await app.read('/api/metrics')
  const found = series.find((s: any) => s.name === name && s.labels === labels)
  assert.ok(found, name + ' ' + labels + ' in ' + JSON.stringify(series))
  const { values } = await app.read(`/api/metric?ids=${found.id}&range=1h`)
  return values[0].reduce((sum: number, v: number | null) => sum + (v ?? 0), 0)
}

test('gauges keep their value, one series for each set of labels', async t => {
  const app = await boot(t)
  assert.equal((await send(app.url, [gauge('queue.depth', '', point({ asDouble: 4 }, 0, { queue: 'mail' }), point({ asInt: '9' }, 0, { queue: 'sms' }))])).status, 200)
  assert.equal(await total(app, 'queue.depth', 'queue=mail'), 4)
  assert.equal(await total(app, 'queue.depth', 'queue=sms'), 9)
  const { services, series } = await app.read('/api/metrics')
  assert.deepEqual(services, [{ name: 'shop', isFull: false }])
  assert.deepEqual([series[0].kind, series[0].latest], ['value', 4])
})

test('running totals become what was added, for each instance and across restarts', async t => {
  const app = await boot(t)
  const start = Date.now()
  const orders = (value: number, since: number, pid = 1) => send(app.url, [counter('orders.placed', '{order}', point({ asDouble: value }, since))], { pid })
  await orders(5, start)
  await orders(12, start)
  await orders(2, start, 2)
  await orders(12, start)
  // The app restarted and counts from zero again.
  await orders(3, start + 1)
  assert.equal(await total(app, 'orders.placed'), 17)
})

test('a total that was already running before Procpulse started is not counted as new', async t => {
  const app = await boot(t)
  const old = Date.now() - 3_600_000
  await send(app.url, [counter('orders.placed', '', point({ asInt: 100 }, old))])
  await send(app.url, [counter('orders.placed', '', point({ asInt: 103 }, old))])
  assert.equal(await total(app, 'orders.placed'), 3)
})

test('a histogram gives an average and a count', async t => {
  const app = await boot(t)
  const start = Date.now()
  const checkout = (count: number, sum: number) => send(app.url, [{ name: 'checkout.duration', unit: 'ms', histogram: { aggregationTemporality: 2, dataPoints: [point({ count, sum }, start)] } }])
  await checkout(0, 0)
  await checkout(4, 480)
  assert.equal(await total(app, 'checkout.duration'), 120)
  assert.equal(await total(app, 'checkout.duration (count)'), 4)
})

test('addresses people visited are not stored, and one app cannot fill the disk with labels', async t => {
  const app = await boot(t)
  await send(app.url, [gauge('a', '', point({ asDouble: 1 }, 0, { 'url.full': 'https://x.example/5550100', zone: 'b' }))])
  assert.equal(await total(app, 'a', 'zone=b'), 1)
  await send(app.url, [gauge('b', '', ...Array.from({ length: 300 }, (_, i) => point({ asDouble: 1 }, 0, { user: i })))])
  const { services, series } = await app.read('/api/metrics')
  assert.deepEqual([series.length, services[0].isFull], [200, true])
})

test('odd reports are refused or skipped', async t => {
  const app = await boot(t)
  assert.equal((await send(app.url, [], { headers: {} })).status, 401)
  assert.equal((await send(app.url, [{ name: 'x' }, gauge('y', '', { asDouble: 'NaN' }, {}), gauge('', '', point({ asDouble: 1 }, 0))])).status, 200)
  assert.deepEqual((await app.read('/api/metrics')).series, [])
})

test('a dashboard chart can show them', async t => {
  const app = await boot(t)
  await send(app.url, [gauge('queue.size', 'By', point({ asDouble: 42 }, 0))])
  const [{ id }] = (await app.read('/api/metrics')).series
  const charts = [{ title: 'Queue', kind: 'line', metric: 'otel:queue.size', targets: [{ server: 'shop', id, name: '' }] }]
  const saved = await (await app.post('/api/dashboards', { name: 'Main', charts })).json() as any
  const { charts: [chart] } = await app.read(`/api/dashboard?id=${saved.id}&range=1h`)
  assert.deepEqual([chart.unit, chart.isRate, chart.series[0].findLast((v: any) => v !== null)], ['By', false, 42])
})
