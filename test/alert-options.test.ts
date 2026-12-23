import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type IncomingHttpHeaders } from 'node:http'
import { createServer as createTcp } from 'node:net'
import fixture from './fixtures/agent.json' with { type: 'json' }
import { boot, connected, eventually } from './helpers.ts'

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

async function receiver(t: any) {
  const calls: { text: string; headers: IncomingHttpHeaders }[] = []
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', chunk => (body += chunk))
    req.on('end', () => { calls.push({ text: JSON.parse(body).text, headers: req.headers }); res.end() })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections(); server.close() })
  return { calls, url: `http://127.0.0.1:${(server.address() as { port: number }).port}` }
}

/** Just enough of a mail server to accept messages. */
async function mailbox(t: any) {
  const mails: string[] = []
  const server = createTcp(socket => {
    let buffer = '', inData = false
    const say = (line: string) => socket.write(line + '\r\n')
    say('220 test')
    socket.on('error', () => {})
    socket.on('data', chunk => {
      buffer += chunk
      for (;;) {
        const end = buffer.indexOf(inData ? '\r\n.\r\n' : '\r\n')
        if (end < 0) return
        const part = buffer.slice(0, end)
        buffer = buffer.slice(end + (inData ? 5 : 2))
        if (inData) { inData = false; mails.push(part); say('250 ok') }
        else if (/^DATA/i.test(part)) { inData = true; say('354 go') }
        else if (/^QUIT/i.test(part)) { say('221 bye'); socket.end() }
        else say('250 ok')
      }
    })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return { mails, url: `smtp://127.0.0.1:${(server.address() as { port: number }).port}` }
}

const report = (change: (p: any) => void) => {
  const message = structuredClone(fixture.status) as any
  change(message.payload.data.process[0])
  return message
}

test('a rule limited to other apps or servers stays silent', { timeout: 20_000 }, async t => {
  const app = await connected(t)
  const hook = await receiver(t)
  const rule = { type: 'process-down', webhook: hook.url }
  await app.post('/api/alerts', { ...rule, name: 'other app', processes: ['worker'] })
  await app.post('/api/alerts', { ...rule, name: 'other server', servers: ['web-2'] })
  await app.post('/api/alerts', { ...rule, name: 'mine', processes: ['probe-app'], servers: ['web-1'] })
  app.agent.send(report(p => (p.status = 'stopped')))
  await eventually(async () => hook.calls, c => c.length >= 1)
  await pause(700)
  assert.deepEqual(hook.calls.map(c => c.text.split(':')[0]), ['mine'])
})

test('below and equal compare a metric; a missing metric never alerts', { timeout: 20_000 }, async t => {
  const app = await connected(t)
  const hook = await receiver(t)
  const rule = { type: 'metric', webhook: hook.url }
  await app.post('/api/alerts', { ...rule, name: 'low', metric: 'Workers', operator: 'below', threshold: 2 })
  await app.post('/api/alerts', { ...rule, name: 'exact', metric: 'Workers', operator: 'equal', threshold: 1 })
  await app.post('/api/alerts', { ...rule, name: 'absent', metric: 'Nothing', operator: 'below', threshold: 5 })
  app.agent.send(report(p => (p.axm_monitor = { Workers: { value: 1 } })))
  await eventually(async () => hook.calls, c => c.length >= 2)
  await pause(700)
  assert.deepEqual(hook.calls.map(c => c.text.split(':')[0]).sort(), ['exact', 'low'])
  assert.equal((await app.post('/api/alerts', { ...rule, name: 'x', metric: 'Workers', operator: 'near', threshold: 1 })).status, 400)
})

test('webhook headers are sent, and never shown again', { timeout: 20_000 }, async t => {
  const app = await connected(t)
  const hook = await receiver(t)
  await app.post('/api/alerts', { name: 'down', type: 'process-down', webhook: hook.url, headers: { 'X-Token': 'hush-hush' } })
  app.agent.send(report(p => (p.status = 'stopped')))
  await eventually(async () => hook.calls, c => c.length === 1)
  assert.equal(hook.calls[0].headers['x-token'], 'hush-hush')
  assert.ok(!JSON.stringify(await app.read('/api/alerts')).includes('hush-hush'))
  assert.equal((await app.post('/api/alerts', { name: 'x', type: 'process-down', webhook: hook.url, headers: { 'bad name': 'x' } })).status, 400)
})

test('a rule can send email instead of a webhook', { timeout: 20_000 }, async t => {
  const mail = await mailbox(t)
  const app = await connected(t, { smtp: { url: mail.url, from: 'procpulse@example.com' } })
  assert.equal((await app.post('/api/alerts', { name: 'down', type: 'process-down', email: 'ops@example.com' })).status, 200)
  app.agent.send(report(p => (p.status = 'stopped')))
  await eventually(async () => mail.mails, m => m.length === 1)
  assert.match(mail.mails[0], /To: ops@example\.com/)
  assert.match(mail.mails[0], /down: probe-app on web-1 is stopped/)
})

test('email is refused when no mail server is set up, and a rule must do something', { timeout: 20_000 }, async t => {
  const app = await boot(t)
  assert.equal((await app.post('/api/alerts', { name: 'x', type: 'process-down', email: 'ops@example.com' })).status, 400)
  assert.equal((await app.post('/api/alerts', { name: 'x', type: 'process-down' })).status, 400)
})

test('a rule can restart the app once when it fires, and the action is recorded', { timeout: 20_000 }, async t => {
  const app = await connected(t)
  const rule = { name: 'leak', type: 'memory', threshold: 1, action: 'restart' }
  assert.equal((await app.post('/api/alerts', { ...rule, cooldown: 5 })).status, 400, 'a short cooldown could restart in a loop')
  assert.equal((await app.post('/api/alerts', { ...rule, type: 'server-offline' })).status, 400)
  assert.equal((await app.post('/api/alerts', { ...rule, action: 'delete' })).status, 400)
  assert.equal((await app.post('/api/alerts', rule)).status, 200)
  app.agent.send(report(p => (p.memory = 50 * 1024 * 1024)))
  const restarts = () => app.agent.received.filter((m: any) => m.payload?.method_name === 'restart')
  await eventually(async () => restarts(), r => r.length === 1)
  app.agent.send({ channel: 'trigger:pm2:result', payload: { meta: { method_name: 'restart', app_name: 0 }, ret: { err: null } } })
  await eventually(() => app.read('/api/events'), e => e.some((x: any) => x.type === 'action' && /restart by alert "leak": done/.test(x.message)))
  await pause(700)
  assert.equal(restarts().length, 1)
})
