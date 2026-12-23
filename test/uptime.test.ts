import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as createSecure } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { boot, eventually } from './helpers.ts'

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** The watched site and the webhook receiver in one: GET is the site, POST is an alert. */
async function site(t: any) {
  const state = { status: 200, body: 'all good', delay: 0, visits: 0, alerts: [] as string[] }
  const server = createServer((req, res) => {
    let sent = ''
    req.on('data', chunk => (sent += chunk))
    req.on('end', () => {
      if (req.method === 'POST') { state.alerts.push(JSON.parse(sent).text); return res.end() }
      state.visits++
      setTimeout(() => res.writeHead(state.status).end(state.body), state.delay)
    })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections(); server.close() })
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  return { state, url, check: { name: 'site', kind: 'http', target: url, webhook: url, interval: 0.2, timeout: 2 } }
}

test('results are kept: latest state, latency history and uptime', { timeout: 20_000 }, async t => {
  const app = await boot(t)
  const s = await site(t)
  const { id } = await (await app.post('/api/checks', s.check)).json() as any
  await eventually(() => app.read(`/api/check?id=${id}`), h => h.points.length >= 1)
  const [check] = await app.read('/api/checks')
  assert.equal(check.last.ok, true)
  assert.ok(check.last.latency >= 0)
  assert.equal(check.uptime, 1)
  s.state.status = 500
  await eventually(() => app.read('/api/checks'), c => c[0].last.ok === false && c[0].last.detail === 'HTTP 500')
  assert.ok((await app.read('/api/checks'))[0].uptime < 1)
})

test('an expected status and text must both match', { timeout: 20_000 }, async t => {
  const app = await boot(t)
  const s = await site(t)
  s.state.status = 404
  await app.post('/api/checks', { ...s.check, status: 404, body: 'all good' })
  await eventually(() => app.read('/api/checks'), c => c[0].last?.ok === true)
  s.state.body = 'broken'
  await eventually(() => app.read('/api/checks'), c => c[0].last.detail === 'expected text not found')
})

test('retries hold the alert back until enough checks fail in a row', { timeout: 20_000 }, async t => {
  const app = await boot(t)
  const s = await site(t)
  s.state.status = 500
  await app.post('/api/checks', { ...s.check, retries: 2 })
  await eventually(async () => s.state.alerts, a => a.length === 1)
  assert.ok(s.state.visits >= 3, `alerted after ${s.state.visits} checks`)
})

test('a slow answer alerts when a latency limit is set', { timeout: 20_000 }, async t => {
  const app = await boot(t)
  const s = await site(t)
  s.state.delay = 120
  await app.post('/api/checks', { ...s.check, maxLatency: 50 })
  await eventually(async () => s.state.alerts, a => a.length === 1)
  assert.match(s.state.alerts[0], /^site took longer than 50 ms/)
})

test('a paused check does not run until it is resumed', { timeout: 20_000 }, async t => {
  const app = await boot(t)
  const s = await site(t)
  const { id } = await (await app.post('/api/checks', s.check)).json() as any
  await eventually(async () => s.state, x => x.visits >= 1)
  assert.equal((await app.post('/api/checks/pause', { id, paused: true })).status, 200)
  await pause(300)
  const visits = s.state.visits
  await pause(700)
  assert.equal(s.state.visits, visits)
  assert.equal((await app.read('/api/checks'))[0].paused, true)
  await app.post('/api/checks/pause', { id, paused: false })
  await eventually(async () => s.state, x => x.visits > visits)
})

test('a certificate close to expiry alerts', { timeout: 20_000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'procpulse-cert-'))
  t.after(() => rmSync(dir, { recursive: true }))
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '5', '-subj', '/CN=localhost', '-keyout', join(dir, 'k'), '-out', join(dir, 'c')], { stdio: 'ignore' })
  const secure = createSecure({ key: readFileSync(join(dir, 'k')), cert: readFileSync(join(dir, 'c')) }, (_req, res) => res.end('ok'))
  await new Promise<void>(resolve => secure.listen(0, '127.0.0.1', resolve))
  t.after(() => { secure.closeAllConnections(); secure.close() })
  const app = await boot(t)
  const s = await site(t)
  await app.post('/api/checks', { ...s.check, target: `https://127.0.0.1:${(secure.address() as { port: number }).port}`, sslDays: 14 })
  await eventually(async () => s.state.alerts, a => a.some(x => /^site: certificate expires in [45] days/.test(x)))
  assert.ok((await app.read('/api/checks'))[0].sslExpires > Date.now())
})
