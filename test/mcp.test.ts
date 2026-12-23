import { test } from 'node:test'
import assert from 'node:assert/strict'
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
})
