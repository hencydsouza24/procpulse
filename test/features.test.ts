import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boot, peer, eventually, connected } from './helpers.ts'
import fixture from './fixtures/agent.json' with { type: 'json' }

test('the agent is asked to stream logs; lines are stored, filtered and searched', async t => {
  const { read, agent } = await connected(t)
  await eventually(async () => agent.received, r => r.some(m => m.payload.method_name === 'startLogging'))
  const line = (data: string, log_type = 'out') => ({ channel: 'logs', payload: { process: { pm_id: 0, name: 'probe-app' }, data, log_type } })
  agent.send(line('order 1 paid\n'))
  agent.send(line('\x1b[31mcard 100% declined\x1b[0m\n', 'err'))
  const all = await eventually(() => read('/api/logs?server=web-1&id=0'), l => l.length === 2)
  assert.deepEqual(all.map((l: any) => [l.stream, l.line]), [['out', 'order 1 paid'], ['err', 'card 100% declined']])
  assert.equal((await read('/api/logs?q=100%25%20dec')).length, 1)
  assert.equal((await read(`/api/logs?after=${all[0].id}`)).length, 1)
})

test('exceptions with the same shape are grouped into one issue', async t => {
  const { read, agent } = await connected(t)
  agent.send(fixture.exception)
  agent.send(fixture.exception)
  const [issue] = await eventually(() => read('/api/issues'), i => i[0]?.count === 2)
  assert.equal(issue.message, 'probe boom')
  assert.equal(issue.process, 'probe-app')
})

test('an admin restarts through the agent, and the action is recorded with who did it', async t => {
  const { read, post, agent, viewer } = await connected(t)
  agent.respond(m => m.payload.method_name === 'restart' && {
    channel: 'trigger:pm2:result', payload: { ret: { err: null, data: { env: { TOKEN: 'leak' } } }, meta: { method_name: 'restart', app_name: m.payload.parameters.name } },
  })
  const target = { server: 'web-1', id: 0, action: 'restart' }
  assert.equal((await post('/api/control', target, viewer)).status, 403)
  assert.equal((await post('/api/control', target, undefined, 'text/plain')).status, 415)
  const res = await post('/api/control', target)
  assert.deepEqual(await res.json(), { ok: true })
  const events = await read('/api/events')
  assert.equal(events[0].type, 'action')
  assert.match(events[0].message, /restart by root: done/)
  assert.ok(!JSON.stringify(events).includes('leak'))
})

test('stop needs the helper; with it the helper is told which process, and its failure is reported', async t => {
  const { url, read, post, agent } = await connected(t)
  const target = { server: 'web-1', id: 0, action: 'stop' }
  assert.match((await (await post('/api/control', target)).json() as any).message, /helper/)

  const helper = await peer(t, url, { 'x-procpulse-role': 'helper' })
  helper.send({ type: 'host', cpu: 12.5, memoryUsed: 1, memoryTotal: 2, diskUsed: 3, diskTotal: 4 })
  const [s] = await eventually(() => read('/api/servers'), s => s[0].host?.cpu === 12.5)
  assert.equal(s.hasHelper, true)
  helper.respond(m => ({ type: 'result', id: m.id, ok: false, message: 'that process is no longer there' }))
  assert.deepEqual(await (await post('/api/control', target)).json(), { ok: false, message: 'that process is no longer there' })
  assert.deepEqual([helper.received[0].action, helper.received[0].processId, helper.received[0].processName], ['stop', 0, 'probe-app'])
  assert.equal(agent.received.filter(m => m.payload.method_name === 'stop').length, 0)
})

test('only actions the app registered can be run, and their reply is returned', async t => {
  const { read, post, agent } = await connected(t)
  agent.send({ channel: 'status:patch', payload: [{ op: 'add', path: '/data/process/0/axm_actions/-', value: { action_name: 'demo:ping', action_type: 'custom' } }] })
  await eventually(() => read('/api/servers'), s => s[0].processes[0].actions.includes('demo:ping'))
  agent.respond(m => m.channel === 'trigger:action' && { channel: 'axm:reply', payload: { process: { pm_id: 0 }, data: { action_name: m.payload.action_name, return: { pong: true } } } })
  assert.deepEqual(await (await post('/api/action', { server: 'web-1', id: 0, name: 'demo:ping' })).json(), { ok: true, data: { pong: true } })
  assert.equal((await (await post('/api/action', { server: 'web-1', id: 0, name: 'km:heapdump' })).json() as any).ok, false)
})

test('a profile the agent sends can be listed and downloaded by admins', async t => {
  const { url, admin, read, agent, viewer } = await connected(t)
  agent.send({ channel: 'profilings', payload: { process: { name: 'probe-app' }, data: { type: 'cpuprofile', data: '{"nodes":[]}' } } })
  const [profile] = await eventually(() => read('/api/profiles'), p => p.length === 1)
  const res = await fetch(`${url}/api/profile?id=${profile.id}`, { headers: { cookie: admin } })
  assert.match(res.headers.get('content-disposition')!, /probe-app.*\.cpuprofile/)
  assert.equal(await res.text(), '{"nodes":[]}')
  assert.equal((await fetch(`${url}/api/profile?id=${profile.id}`, { headers: { cookie: viewer } })).status, 403)
})

test('logs can be cut off at a moment, to show what led up to an error', async t => {
  const app = await connected(t)
  const start = Date.now()
  for (const at of [1000, 2000, 3000]) {
    app.agent.send({ channel: 'logs', payload: { at: start + at, process: { name: 'api', pm_id: 0 }, log_type: 'out', data: 'line ' + at } })
  }
  await eventually(() => app.read('/api/logs?q=line'), l => l.length === 3)
  const lines = await app.read('/api/logs?q=line&until=' + (start + 2500))
  assert.deepEqual(lines.map((l: any) => l.line), ['line 1000', 'line 2000'])
})
