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

test('bad rules and checks are refused', { timeout: 20_000 }, async t => {
  const app = await boot(t)
  const status = async (path: string, body: unknown) => (await app.post(path, body)).status
  assert.equal(await status('/api/alerts', { name: 'x', type: 'nope', webhook: 'http://x' }), 400)
  assert.equal(await status('/api/alerts', { name: 'x', type: 'cpu', webhook: 'file:///etc' }), 400)
  assert.equal(await status('/api/checks', { name: 'x', kind: 'tcp', target: 'nohost', webhook: 'http://x' }), 400)
  assert.equal((await app.post('/api/checks', {}, app.viewer)).status, 403)
})
