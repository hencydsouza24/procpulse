import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boot, connected, eventually } from './helpers.ts'
import fixture from './fixtures/agent.json' with { type: 'json' }

const pm2 = (fixture.status as any).payload.data
const TRACE = 'ab'.repeat(16)
const attributes = (values: Record<string, string | number>) =>
  Object.entries(values).map(([key, v]) => ({ key, value: typeof v === 'number' ? { intValue: v } : { stringValue: v } }))
const line = (body: unknown, level = '', extra = {}) => ({ timeUnixNano: `${Date.now()}000000`, body: typeof body === 'string' ? { stringValue: body } : body, severityText: level, ...extra })
const send = (url: string, resource: Record<string, string | number>, ...logRecords: object[]) =>
  fetch(url + '/v1/logs', { method: 'POST', headers: { 'content-type': 'application/json', 'x-km-public': 'pub', 'x-km-secret': 'sec' }, body: JSON.stringify({ resourceLogs: [{ resource: { attributes: attributes(resource) }, scopeLogs: [{ logRecords }] }] }) })

test('lines sent through OpenTelemetry are in the logs, with level, trace and stack', async t => {
  const app = await boot(t)
  assert.equal((await fetch(app.url + '/v1/logs', { method: 'POST', body: '{}' })).status, 401)
  assert.equal((await send(app.url, { 'service.name': 'worker' },
    line('stock is low', 'warn', { severityNumber: 13 }),
    line('card declined', 'error', { severityNumber: 17, traceId: TRACE, attributes: attributes({ 'exception.stacktrace': 'Error: card declined\n    at pay (/srv/pay.js:3:1)' }) }),
    line({ kvlistValue: { values: attributes({ order: 7 }) } }),
    line(''), {},
  )).status, 200)
  const [warning, failure, structured, ...rest] = await app.read('/api/logs')
  assert.deepEqual([warning.server, warning.process, warning.stream, warning.line], ['OpenTelemetry', 'worker', 'out', '[warn] stock is low'])
  assert.deepEqual([failure.stream, failure.line.includes('/srv/pay.js:3:1'), failure.line.includes(TRACE)], ['err', true, true])
  assert.equal(structured.line, '{"order":7}')
  assert.equal(rest.length, 0)
})

test('each app can be read on its own', async t => {
  const app = await boot(t)
  await send(app.url, { 'service.name': 'worker' }, line('one'))
  await send(app.url, { 'service.name': 'mailer' }, line('two'))
  const apps = await eventually(() => app.read('/api/log-apps'), l => l.length === 2)
  assert.deepEqual(apps.map((a: any) => a.name), ['mailer', 'worker'])
  assert.deepEqual((await app.read(`/api/logs?server=OpenTelemetry&id=${apps[1].id}`)).map((l: any) => l.line), ['one'])
})

test('an app whose output PM2 already delivers is not listed twice', async t => {
  const app = await connected(t)
  await eventually(() => app.read('/api/servers'), l => l[0]?.processes.length)
  const { pid, name } = pm2.process[0]
  await send(app.url, { 'service.name': name }, line('same name'))
  await send(app.url, { 'service.name': 'other', 'host.name': pm2.server.hostname, 'process.pid': pid }, line('same process'))
  await send(app.url, { 'service.name': 'elsewhere', 'host.name': 'another-machine', 'process.pid': pid }, line('same number by chance'))
  assert.deepEqual((await app.read('/api/logs')).map((l: any) => l.line), ['same number by chance'])
})
