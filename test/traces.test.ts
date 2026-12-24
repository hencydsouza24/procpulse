import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { boot, eventually } from './helpers.ts'

const KEYS = { 'x-km-public': 'pub', 'x-km-secret': 'sec' }
const SERVER = 2
const CLIENT = 3
const FAILED = { code: 2 }
/** Ends in 0001, so it is not in the sample that is kept no matter what. */
const PLAIN = 'a'.repeat(28) + '0001'

const attributes = (values: Record<string, string | number>) =>
  Object.entries(values).map(([key, v]) => ({ key, value: typeof v === 'number' ? { intValue: v } : { stringValue: v } }))
/** A span the way the OpenTelemetry exporter writes it. Times are in milliseconds from ten seconds ago. */
const origin = Date.now() - 10_000
const span = (traceId: string, spanId: string, parentSpanId: string, kind: number, name: string, start: number, duration: number, values = {}, status = {}) => ({
  traceId, spanId, parentSpanId, kind, name, status, attributes: attributes(values),
  startTimeUnixNano: `${origin + start}000000`, endTimeUnixNano: `${origin + start + duration}000000`,
})
const from = (service: string, ...spans: object[]) => ({ resourceSpans: [{ resource: { attributes: attributes({ 'service.name': service }) }, scopeSpans: [{ spans }] }] })
const batch = (...spans: object[]) => from('shop-api', ...spans)
const send = (url: string, body: unknown, headers: Record<string, string> = KEYS) =>
  fetch(url + '/v1/traces', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
const get = (traceId: string, id: string, duration: number, status = 200) =>
  span(traceId, id, '', SERVER, 'GET', 0, duration, { 'http.request.method': 'GET', 'http.route': '/orders/:id', 'http.response.status_code': status })

test('every request counts, and only slow, failed and sampled ones are kept whole', async t => {
  const app = await boot(t, { traceSettleMs: 20 })
  const slow = 'b'.repeat(28) + '0001'
  const failed = 'c'.repeat(28) + '0001'
  const sampled = 'd'.repeat(28) + '0000'
  // The steps of a slow request arrive before the request itself, in an earlier batch.
  assert.equal((await send(app.url, batch(
    span(slow, '02', '01', CLIENT, 'mongodb.find', 100, 1300, { 'db.system': 'mongodb', 'db.operation': 'find', 'db.mongodb.collection': 'orders', 'db.statement': '{"phone":"555-0100"}' }),
  ))).status, 200)
  await send(app.url, batch(get(slow, '01', 1500), get(PLAIN, '01', 100), get(failed, '01', 50, 500), get(sampled, '01', 150)))

  const kept = await eventually(() => app.read('/api/traces'), l => l.length === 3)
  assert.deepEqual(kept.map((r: any) => r.id).sort(), [slow, failed, sampled])
  assert.deepEqual((await app.read('/api/traces?show=failed')).map((r: any) => r.id), [failed])
  assert.equal((await app.read('/api/traces?show=slowest'))[0].id, slow)
  assert.equal((await app.read('/api/traces?name=nope')).length, 0)
  // Log lines carry IDs of requests that may not have been kept.
  assert.deepEqual((await app.read(`/api/traces?ids=${failed},${PLAIN},nope`)).map((r: any) => r.id), [failed])

  const { services, operations } = await app.read('/api/operations')
  assert.deepEqual(services, ['shop-api'])
  const orders = operations.find((o: any) => o.kind === 'request')
  assert.deepEqual([orders.name, orders.count, orders.failed, orders.mean], ['GET /orders/:id', 4, 1, 450])
  assert.ok(orders.p95 > 1300 && orders.p95 < 1700, String(orders.p95))
  const find = operations.find((o: any) => o.kind === 'database')
  assert.deepEqual([find.name, find.count], ['mongodb find orders', 1])

  const trace = await app.read('/api/trace?id=' + slow)
  assert.deepEqual([trace.service, trace.name, trace.duration, trace.failed], ['shop-api', 'GET /orders/:id', 1500, false])
  assert.deepEqual(trace.spans.map((s: any) => [s.id, s.parentId, s.start, s.duration]).sort(), [['01', '', 0, 1500], ['02', '01', 100, 1300]])
  assert.equal((await fetch(app.url + '/api/trace?id=nope', { headers: { cookie: app.admin } })).status, 404)
})

test('a request that another traced program made is listed under its own name', async t => {
  const app = await boot(t, { traceSettleMs: 20 })
  const id = 'f'.repeat(28) + '0001'
  await send(app.url, batch(
    span(id, '01', '', CLIENT, 'GET', 0, 1300, { 'http.request.method': 'GET', 'server.address': 'shop.example.com' }),
    span(id, '02', '01', SERVER, 'GET', 10, 1200, { 'http.request.method': 'GET', 'http.route': '/orders/:id' }),
  ))
  const [kept] = await eventually(() => app.read('/api/traces?name=' + encodeURIComponent('GET /orders/:id')), l => l.length === 1)
  assert.deepEqual([kept.id, kept.duration], [id, 1200])
})

// Shaped like what Next.js 16.5 sends through @vercel/otel 2.3.
test('a Next.js request on Vercel counts, though the step above it stays with Vercel', async t => {
  const app = await boot(t, { traceSettleMs: 20 })
  const id = 'e'.repeat(28) + '0001'
  await send(app.url, from('shop-web',
    span(id, '02', '01', CLIENT, 'fetch GET https://api.example.com/price?email=a@example.com', 5, 40, { 'http.method': 'GET', 'http.url': 'https://api.example.com/price?email=a@example.com', 'net.peer.name': 'api.example.com', 'net.peer.port': '443', 'http.status_code': 200 }),
    span(id, '01', 'ff', SERVER, 'GET /products/[id]', 0, 1500, { 'http.method': 'GET', 'http.target': '/products/7?email=a@example.com', 'http.route': '/products/[id]', 'http.status_code': 200 }),
  ))
  const [kept] = await eventually(() => app.read('/api/traces'), l => l.length === 1)
  assert.deepEqual([kept.service, kept.name, kept.duration], ['shop-web', 'GET /products/[id]', 1500])
  const trace = await app.read('/api/trace?id=' + id)
  assert.deepEqual(trace.spans.map((s: any) => s.name).sort(), ['GET /products/[id]', 'GET api.example.com'])
})

test('what people typed, asked or searched for is never stored', async t => {
  const app = await boot(t, { traceSettleMs: 20 })
  const id = 'e'.repeat(28) + '0000'
  await send(app.url, batch(
    span(id, '01', '', SERVER, 'GET', 0, 5, { 'http.method': 'GET', 'http.target': '/find?phone=5550100', 'url.full': 'https://x.example/find?phone=5550100', 'http.status_code': 200 }),
    span(id, '02', '01', 1, 'ai.generateText', 1, 2, { 'ai.prompt': 'my number is 5550100' }, { ...FAILED, message: 'bad number 5550100' }),
    span(id, '03', '01', CLIENT, 'pg.query', 1, 2, { 'db.system': 'postgresql', 'db.statement': "SELECT * FROM guests WHERE phone = '5550100' AND id = 5550100" }),
    span(id, '04', '01', CLIENT, 'GET', 1, 2, { 'http.request.method': 'GET', 'server.address': 'api.example.com', 'url.full': 'https://api.example.com/5550100' }),
  ))
  const trace = await eventually(() => app.read('/api/trace?id=' + id), r => r.spans?.length === 4)
  assert.ok(!JSON.stringify([trace, await app.read('/api/operations')]).includes('5550100'))
  assert.deepEqual(trace.spans.map((s: any) => s.name).sort(), ['GET (no route)', 'GET api.example.com', 'ai.generateText', 'postgresql SELECT * FROM guests WHERE phone = ? AND id = ?'].sort())
})

test('the map shows which app calls what, and tells apps on one machine apart', async t => {
  const app = await boot(t, { traceSettleMs: 20 })
  // Not kept as a request, and still on the map.
  const id = 'a'.repeat(28) + '0001'
  const call = (spanId: string, port: number, ms: number, status = {}) =>
    span(id, spanId, '01', CLIENT, 'GET', 1, ms, { 'http.request.method': 'GET', 'server.address': '127.0.0.1', 'server.port': port }, status)
  await send(app.url, from('web', span(id, '01', '', SERVER, 'GET', 0, 100, { 'http.request.method': 'GET', 'http.route': '/' }),
    call('02', 3002, 50), call('03', 9999, 20, FAILED), call('04', 3001, 5)))
  await send(app.url, from('web', span(id, '05', '04', SERVER, 'GET', 2, 4, { 'http.request.method': 'GET', 'http.route': '/self' })))
  await send(app.url, from('orders', span(id, '06', '02', SERVER, 'GET', 5, 40, { 'http.request.method': 'GET', 'http.route': '/orders' }),
    // One query, reported by the library and again by the driver below it.
    span(id, '07', '06', CLIENT, 'mongoose', 6, 30, { 'db.system': 'mongoose', 'db.operation': 'find' }),
    span(id, '08', '07', CLIENT, 'mongodb', 7, 20, { 'db.system': 'mongodb', 'db.operation': 'find' })))

  const map = await eventually(() => app.read('/api/map'), m => m.edges.some((e: any) => e.to === 'app orders'))
  assert.deepEqual(map.edges.map((e: any) => [e.from, e.to, e.count, e.failed, e.mean]).sort(), [
    ['app orders', 'database mongodb', 1, 0, 20],
    ['app web', 'app orders', 1, 0, 50],
    ['app web', 'external 127.0.0.1:9999', 1, 1, 20],
  ])
  assert.deepEqual(map.nodes.map((n: any) => [n.id, n.count]).sort(), [
    ['app orders', 1], ['app web', 2], ['database mongodb', 1], ['external 127.0.0.1:9999', 1],
  ])
  assert.equal((await app.read('/api/traces')).length, 0)
})

test('only a server key can send, in a format we read', async t => {
  const app = await boot(t, { traceSettleMs: 20 })
  assert.equal((await send(app.url, batch(), {})).status, 401)
  assert.equal((await send(app.url, batch(), { ...KEYS, 'x-km-secret': 'wrong' })).status, 401)
  const basic = (pair: string) => ({ authorization: 'Basic ' + Buffer.from(pair).toString('base64') })
  assert.equal((await send(app.url, batch(), basic('pub:sec'))).status, 200)
  assert.equal((await send(app.url, batch(), basic('pub:wrong'))).status, 401)
  const protobuf = await send(app.url, batch(), { ...KEYS, 'content-type': 'application/x-protobuf' })
  assert.equal(protobuf.status, 415)
  assert.match((await protobuf.json() as any).msg, /http\/json/)
  const raw = (body: BodyInit, headers = {}) => fetch(app.url + '/v1/traces', { method: 'POST', headers: { 'content-type': 'application/json', ...KEYS, ...headers }, body })
  assert.equal((await raw('{')).status, 400)
  assert.equal((await raw(gzipSync(JSON.stringify(batch(get(PLAIN, '01', 2000)))), { 'content-encoding': 'gzip' })).status, 200)
  // A small file that unpacks to a huge one.
  assert.equal((await raw(gzipSync(Buffer.alloc(30_000_000)), { 'content-encoding': 'gzip' })).status, 413)
  // Nonsense inside is skipped, not fatal.
  assert.equal((await send(app.url, { resourceSpans: [null, { scopeSpans: 5 }, { scopeSpans: [{ spans: [null, {}, { traceId: 'x' }] }] }] })).status, 200)
  await eventually(() => app.read('/api/traces'), l => l.length === 1)
  assert.equal((await fetch(app.url + '/api/traces')).status, 401)
})
