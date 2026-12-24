import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { connected, eventually } from './helpers.ts'

test('tokens gate MCP; viewers read, only admin tokens control; controls are recorded', { timeout: 30_000 }, async t => {
  const app = await connected(t)
  app.agent.respond(m => m.channel === 'trigger:pm2:action' && m.payload.method_name === 'restart'
    ? { channel: 'trigger:pm2:result', payload: { meta: { method_name: 'restart', app_name: m.payload.parameters.name }, ret: {} } }
    : undefined)

  assert.equal((await app.post('/api/tokens', { name: 'x', role: 'admin' }, app.viewer)).status, 403)
  const make = async (role: string) => (await (await app.post('/api/tokens', { name: role + '-bot', role })).json() as any).token as string
  const viewer = await make('viewer')
  const admin = await make('admin')
  assert.ok(!JSON.stringify(await app.read('/api/tokens')).includes(admin))

  const raw = (headers: Record<string, string>) => fetch(app.url + '/mcp', { method: 'POST', headers, body: '{}' })
  assert.equal((await raw({})).status, 401)
  assert.equal((await raw({ authorization: 'Bearer nope' })).status, 401)
  assert.equal((await raw({ authorization: 'Bearer ' + admin, origin: 'https://evil.example' })).status, 403)

  const connect = async (token: string) => {
    const client = new Client({ name: 'test', version: '1' })
    await client.connect(new StreamableHTTPClientTransport(new URL(app.url + '/mcp'), { requestInit: { headers: { authorization: 'Bearer ' + token } } }))
    t.after(() => client.close())
    return async (name: string, args: Record<string, unknown> = {}) =>
      JSON.parse(((await client.callTool({ name, arguments: args })).content as any)[0].text)
  }
  const asViewer = await connect(viewer)
  const asAdmin = await connect(admin)
  const [server] = await asViewer('list_servers')
  await fetch(app.url + '/v1/metrics', { method: 'POST', headers: { 'content-type': 'application/json', 'x-km-public': 'pub', 'x-km-secret': 'sec' }, body: JSON.stringify({ resourceMetrics: [{ scopeMetrics: [{ metrics: [{ name: 'queue', gauge: { dataPoints: [{ asDouble: 7, timeUnixNano: `${Date.now()}000000` }] } }] }] }] }) })
  assert.ok((await asViewer('app_metrics', { name: 'queue' })).series[0].values.includes(7))
  const target = { server: server.name, id: server.processes[0].id, action: 'restart' }
  assert.equal((await asViewer('control_process', target)).ok, false)
  assert.equal(app.agent.received.filter(m => m.payload?.method_name === 'restart').length, 0)
  assert.equal((await asAdmin('control_process', target)).ok, true)
  const start = Date.now()
  for (const at of [1000, 3000]) app.agent.send({ channel: 'logs', payload: { at: start + at, process: { name: 'api', pm_id: 0 }, log_type: 'out', data: 'line ' + at } })
  await eventually(() => asViewer('search_logs', { search: 'line' }), l => l.length === 2)
  assert.deepEqual((await asViewer('search_logs', { search: 'line', until: new Date(start + 2000).toISOString() })).map((l: any) => l.line), ['line 1000'])
  assert.match((await asViewer('search_logs', { until: 'last week' })).error, /ISO/)
  assert.ok((await asViewer('recent_events')).some((e: any) => e.message === 'restart by token admin-bot: done'))

  // Alerts, checks and dashboards: everyone reads, only admin tokens change.
  const rule = { name: 'busy', type: 'cpu', threshold: 90, webhook: 'http://127.0.0.1:9/secret-path' }
  assert.equal((await asViewer('save_alert', rule)).ok, false)
  assert.deepEqual(await asViewer('list_alerts'), [])
  assert.match((await asAdmin('save_alert', { name: 'x', type: 'cpu' })).error, /webhook/)
  const { id } = await asAdmin('save_alert', rule)
  assert.equal((await asAdmin('save_alert', { id, threshold: 80 })).id, id)
  const [saved] = await asViewer('list_alerts')
  assert.deepEqual([saved.name, saved.threshold, saved.hasWebhook], ['busy', 80, true])
  assert.ok(!JSON.stringify(saved).includes('secret-path'))
  assert.deepEqual(await asAdmin('pause_item', { kind: 'alert', id, paused: true }), { ok: true })
  assert.equal((await asViewer('list_alerts'))[0].paused, true)

  const check = await asAdmin('save_check', { name: 'port', kind: 'tcp', target: new URL(app.url).host, webhook: rule.webhook })
  await eventually(() => asViewer('list_checks'), c => c[0]?.last?.ok === true)
  assert.equal((await asViewer('check_history', { id: check.id }))[0].ok, 1)

  const { id: servedBy, name } = server.processes[0]
  const board = await asAdmin('save_dashboard', { name: 'Main', charts: [{ title: 'CPU', metric: 'cpu', targets: [{ server: server.name, id: servedBy, name }] }] })
  assert.equal((await asViewer('get_dashboard', { id: board.id })).charts[0].title, 'CPU')
  assert.match((await asViewer('get_dashboard', { id: 999 })).error, /no such dashboard/)
  assert.equal((await asViewer('delete_item', { kind: 'dashboard', id: board.id })).ok, false)
  for (const [kind, id] of [['alert', saved.id], ['check', check.id], ['dashboard', board.id]]) assert.deepEqual(await asAdmin('delete_item', { kind, id }), { ok: true })
  assert.deepEqual([await asViewer('list_alerts'), await asViewer('list_checks'), await asViewer('list_dashboards')], [[], [], []])
})

test('an agent is told where to start, which tools change things, and finds /llms.txt without a login', { timeout: 30_000 }, async t => {
  const app = await connected(t)
  const { token } = await (await app.post('/api/tokens', { name: 'bot', role: 'viewer' })).json() as any
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(app.url + '/mcp'), { requestInit: { headers: { authorization: 'Bearer ' + token } } }))
  t.after(() => client.close())
  const { tools } = await client.listTools()
  assert.equal((await client.callTool({ name: 'delete_item', arguments: { kind: 'alert', id: 1 } })).isError, true)
  assert.ok(!(await client.callTool({ name: 'list_alerts', arguments: {} })).isError)
  const instructions = client.getInstructions()!
  for (const name of instructions.match(/\b[a-z]+_[a-z]+\b/g)!) assert.ok(tools.some(x => x.name === name), name)
  assert.deepEqual(tools.filter(x => !x.annotations?.readOnlyHint).map(x => x.name).sort(),
    ['control_process', 'delete_item', 'pause_item', 'save_alert', 'save_check', 'save_dashboard', 'test_message'])

  const skill = readFileSync(new URL('../skills/procpulse/SKILL.md', import.meta.url), 'utf8')
  for (const [, name] of skill.matchAll(/`([a-z]+_[a-z]+)`/g)) assert.ok(tools.some(x => x.name === name), `the skill names ${name}`)
  const page = await fetch(app.url + '/llms.txt')
  assert.match(page.headers.get('content-type')!, /^text\/plain/)
  assert.match(await page.text(), /\/mcp/)
})
