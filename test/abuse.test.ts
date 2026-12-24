// What one server key, a viewer or a stranger can send must not slow down or stop the shared process.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createAuthService } from '../src/modules/auth/auth.service.ts'
import type { Db } from '../src/modules/db/db.service.ts'
import { readSpans } from '../src/modules/trace/otlp.ts'
import { createUserService } from '../src/modules/user/user.service.ts'
import fixture from './fixtures/agent.json' with { type: 'json' }
import { boot, connected, eventually, peer } from './helpers.ts'

const sendLog = (url: string, line: string) => fetch(url + '/v1/logs', { method: 'POST', headers: serverKey, body: JSON.stringify({ resourceLogs: [{ resource: { attributes: [{ key: 'service.name', value: { stringValue: 'shop' } }] }, scopeLogs: [{ logRecords: [{ body: { stringValue: line } }] }] }] }) }).then(r => r.status)
const serverKey = { 'content-type': 'application/json', 'x-km-public': 'pub', 'x-km-secret': 'sec' }

test('a malformed report from one server changes nothing for anyone', async t => {
  const app = await connected(t)
  await app.post('/api/alerts', { name: 'thrown', type: 'exception', cooldown: 60, action: 'restart' })
  const before = await app.read('/api/servers')
  const good = fixture.status.payload.data
  for (const [i, process] of [{}, 5, 'x', [null], [{ axm_actions: 5 }], [{ axm_monitor: { HTTP: null } }]].entries()) {
    const bad = await peer(t, app.url, { 'x-km-server': 'bad-' + i })
    bad.send({ channel: 'status', payload: { data: { ...good, process } } })
    bad.send({ channel: 'process:exception', payload: { process: { name: 'api', pm_id: 0 }, data: { message: 'bad ' + i } } })
    await eventually(() => app.read('/api/events'), events => events.some((e: any) => e.message === 'bad ' + i))
  }
  for (const value of [{}, [null]]) app.agent.send({ channel: 'status:patch', payload: [{ op: 'replace', path: '/data/process', value }] })
  app.agent.send({ channel: 'process:exception', payload: { process: { name: 'api', pm_id: 0 }, data: { message: 'after the patch' } } })
  await eventually(() => app.read('/api/events'), events => events.some((e: any) => e.message === 'after the patch'))
  // Long enough for the rule to run its action.
  await new Promise(resolve => setTimeout(resolve, 600))
  const names = (servers: any[]) => servers.map(s => [s.name, s.processes.map((p: any) => p.name)])
  assert.deepEqual(names(await app.read('/api/servers')), names(before))
  assert.equal((await fetch(app.url + '/api/apps', { headers: { cookie: app.admin } })).status, 200)
  assert.equal(await sendLog(app.url, 'still taken'), 200)
})

test('a report without processes does not stop logs from other apps, and names are always text', async t => {
  const app = await boot(t)
  const agent = await peer(t, app.url)
  agent.send({ channel: 'status', payload: { data: { process: null, server: { hostname: { a: 1 } } } } })
  const [server] = await eventually(() => app.read('/api/servers'), s => s.length === 1)
  assert.equal(typeof server.server.hostname, 'string')
  assert.equal(await sendLog(app.url, 'hello'), 200)
  await eventually(() => app.read('/api/logs'), logs => logs.some((l: any) => l.line === 'hello'))
  agent.send({ channel: 'status', payload: { data: { process: [{ ...fixture.status.payload.data.process[0], name: { a: 1 }, cpu: 'x' }] } } })
  const [changed] = await eventually(() => app.read('/api/servers'), s => s[0].processes.length === 1)
  assert.equal(typeof changed.processes[0].name, 'string')
  assert.notEqual(typeof changed.processes[0].cpu, 'string')
})

const statement = (sql: string) => readSpans({ resourceSpans: [{ scopeSpans: [{ spans: [{
  traceId: 'a'.repeat(32), spanId: '1', kind: 3, startTimeUnixNano: '1700000000000000000', endTimeUnixNano: '1700000000001000000',
  attributes: [{ key: 'db.system', value: { stringValue: 'postgresql' } }, { key: 'db.statement', value: { stringValue: sql } }],
}] }] }] })[0].name.replace('postgresql ', '')

test('any statement is read quickly, and its values are left out', () => {
  for (const sql of ['"' + '@'.repeat(100_000), '"\\'.repeat(50_000), "'\\".repeat(50_000), '"@'.repeat(50_000)]) {
    const started = performance.now()
    statement(sql)
    assert.ok(performance.now() - started < 1000, sql.slice(0, 6))
  }
  assert.equal(statement('SELECT "id" FROM "guests" WHERE phone = \'it\'\'s 5\' AND n = 42'), 'SELECT "id" FROM "guests" WHERE phone = ? AND n = ?')
  assert.equal(statement('SELECT * FROM guests WHERE email = "ann@example.com" AND id = 7'), 'SELECT * FROM guests WHERE email = ? AND id = ?')
  // A quote that never closes hides the rest.
  assert.equal(statement('SELECT 1 -- 5" wide\n WHERE name = \'ann\''), 'SELECT ? -- ??')
})

test('a log request returns at least one and at most 1000 lines', async t => {
  const app = await connected(t)
  for (let i = 0; i < 1100; i++) app.agent.send({ channel: 'logs', payload: { process: { name: 'api', pm_id: 0 }, data: 'line ' + i, log_type: 'out' } })
  await eventually(() => app.read('/api/logs?q=line 1099'), l => l.length === 1)
  for (const [limit, lines] of [['-1', 1], ['0.5', 1], ['5000', 1000], ['', 200]] as const) assert.equal((await app.read('/api/logs?limit=' + limit)).length, lines, limit)
})

test('a flood of wrong passwords does not keep others from signing in', async t => {
  const app = await boot(t)
  let answered = 0
  const login = (name: string, password: string) => fetch(app.url + '/api/login', { method: 'POST', body: JSON.stringify({ name, password }) }).then(r => r.status)
  const guesses = Array.from({ length: 80 }, (_, i) => login('nobody' + i, 'x').then(status => { answered++; return status }))
  await Promise.race(guesses)
  assert.equal(await login('root', 'correct horse battery'), 200)
  assert.ok(answered < 60, `${answered} guesses went first`)
  assert.deepEqual(new Set(await Promise.all(guesses)), new Set([401]))
})

test('a login refused because of a flood does not count as a wrong password', async () => {
  const db = { get: async () => undefined } as unknown as Db
  const auth = createAuthService(db, createUserService(db), () => undefined)
  const attempt = (name: string) => auth.checkPassword('address', name, 'x').then(() => 200, error => error.status as number)
  const flood = ['a', 'b'].map(attempt)
  const early = attempt('early')
  for (let i = 0; i < 200; i++) flood.push(attempt('n' + i))
  assert.equal(await early, 503)
  for (let i = 0; i < 5; i++) assert.equal(await attempt('early'), 401)
  assert.equal(await attempt('early'), 429)
  await Promise.all(flood)
})
