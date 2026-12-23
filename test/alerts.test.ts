import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import fixture from './fixtures/agent.json' with { type: 'json' }
import { boot, connected, eventually } from './helpers.ts'

/** A webhook receiver that can also play the monitored web app. */
async function receiver(t: any) {
  const texts: string[] = []
  const state = { status: 200 }
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', chunk => (body += chunk))
    req.on('end', () => {
      if (body) texts.push(JSON.parse(body).text)
      res.writeHead(req.method === 'GET' ? state.status : 200).end()
    })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections(); server.close() })
  const port = (server.address() as { port: number }).port
  return { texts, state, port, url: `http://127.0.0.1:${port}` }
}
const seen = (texts: string[], count: number) => eventually(async () => texts, x => x.length >= count)
const status = (value: string) => {
  const message = structuredClone(fixture.status) as any
  message.payload.data.process[0].status = value
  return message
}

test('a stopped process alerts once, then reports recovery; the webhook stays secret', { timeout: 20_000 }, async t => {
  const app = await connected(t)
  const hook = await receiver(t)
  await app.post('/api/alerts', { name: 'down', type: 'process-down', webhook: hook.url + '/secret-path', cooldown: 0 })
  assert.ok(!JSON.stringify(await app.read('/api/alerts')).includes('secret-path'))
  app.agent.send(status('stopped'))
  await seen(hook.texts, 1)
  await new Promise(resolve => setTimeout(resolve, 700))
  assert.equal(hook.texts.length, 1)
  app.agent.send(status('online'))
  await seen(hook.texts, 2)
  assert.match(hook.texts[1], /^Recovered: down:/)
  assert.equal((await app.read('/api/events')).filter((e: any) => e.type === 'alert').length, 2)
})

test('a failing uptime check alerts once and recovers', { timeout: 20_000 }, async t => {
  const app = await boot(t)
  const hook = await receiver(t)
  hook.state.status = 500
  await app.post('/api/checks', { name: 'site', kind: 'http', target: hook.url, webhook: hook.url, interval: 0.2, timeout: 2 })
  await seen(hook.texts, 1)
  await new Promise(resolve => setTimeout(resolve, 700))
  assert.deepEqual(hook.texts, ['site is not answering'])
  hook.state.status = 200
  await seen(hook.texts, 2)
})

const exception = (message: string) => ({ channel: 'process:exception', payload: { process: { name: 'api', pm_id: 0 }, data: { message, stack: 'Error: x\n    at run (app.js:1:1)' } } })

test('an exception alerts once per cooldown, with no recovery message', { timeout: 20_000 }, async t => {
  const app = await connected(t)
  const hook = await receiver(t)
  app.agent.send(exception('before the rule existed'))
  await eventually(() => app.read('/api/events'), e => e.length === 1)
  await app.post('/api/alerts', { name: 'errors', type: 'exception', webhook: hook.url, cooldown: 60 })
  app.agent.send(exception('payment timed out'))
  await seen(hook.texts, 1)
  app.agent.send(exception('payment timed out again'))
  await new Promise(resolve => setTimeout(resolve, 700))
  assert.equal(hook.texts.length, 1)
  assert.match(hook.texts[0], /^errors: api on web-1 threw: payment timed out$/)
})

test('a custom metric over its threshold alerts; the metric name is required', { timeout: 20_000 }, async t => {
  const app = await connected(t)
  const hook = await receiver(t)
  assert.equal((await app.post('/api/alerts', { name: 'q', type: 'metric', threshold: 100, webhook: hook.url })).status, 400)
  await app.post('/api/alerts', { name: 'q', type: 'metric', metric: 'Queue depth', threshold: 100, webhook: hook.url })
  const message = status('online')
  message.payload.data.process[0].axm_monitor = { 'Queue depth': { value: 250 } }
  app.agent.send(message)
  await seen(hook.texts, 1)
  assert.match(hook.texts[0], /Queue depth at or above 100/)
})

test('an OpenTelemetry metric alerts for each set of labels, and only for the chosen apps', { timeout: 20_000 }, async t => {
  const app = await boot(t)
  const hook = await receiver(t)
  const send = (service: string, values: Record<string, number>, minutesAgo = 1) => fetch(app.url + '/v1/metrics', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-km-public': 'pub', 'x-km-secret': 'sec' },
    body: JSON.stringify({ resourceMetrics: [{ resource: { attributes: [{ key: 'service.name', value: { stringValue: service } }] }, scopeMetrics: [{ metrics: [{ name: 'queue.depth', gauge: {
      dataPoints: Object.entries(values).map(([queue, asDouble]) => ({ asDouble, timeUnixNano: `${Date.now() - minutesAgo * 60_000}000000`, attributes: [{ key: 'queue', value: { stringValue: queue } }] })),
    } }] }] }] }),
  })
  const rule = { name: 'queue', type: 'otel-metric', metric: 'queue.depth', threshold: 100, cooldown: 60, webhook: hook.url }
  assert.equal((await app.post('/api/alerts', { ...rule, metric: '' })).status, 400)
  assert.equal((await app.post('/api/alerts', { ...rule, action: 'restart' })).status, 400)
  await app.post('/api/alerts', { ...rule, processes: ['shop'] })
  await send('shop', { mail: 250, sms: 3 })
  await send('other', { mail: 999 })
  // Too old to say anything about now.
  await send('shop', { fax: 999 }, 30)
  await seen(hook.texts, 1)
  await new Promise(resolve => setTimeout(resolve, 1500))
  assert.deepEqual(hook.texts, ['queue: queue.depth (queue=mail) of shop at or above 100, now 250'])
  const [event] = await app.read('/api/events')
  assert.deepEqual([event.server, event.process, event.type], ['OpenTelemetry', 'shop', 'alert'])
})

test('bad rules and checks are refused', { timeout: 20_000 }, async t => {
  const app = await boot(t)
  const status = async (path: string, body: unknown) => (await app.post(path, body)).status
  assert.equal(await status('/api/alerts', { name: 'x', type: 'nope', webhook: 'http://x' }), 400)
  assert.equal(await status('/api/alerts', { name: 'x', type: 'cpu', webhook: 'file:///etc' }), 400)
  assert.equal(await status('/api/checks', { name: 'x', kind: 'tcp', target: 'nohost', webhook: 'http://x' }), 400)
  assert.equal((await app.post('/api/checks', {}, app.viewer)).status, 403)
})
