import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import packageJson from '../package.json' with { type: 'json' }
import { boot, eventually } from './helpers.ts'

async function releases(t: any, tag: string) {
  const state = { asked: 0 }
  const server = createServer((_req, res) => {
    state.asked++
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ tag_name: tag, html_url: 'https://evil.example/' }))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections(); server.close() })
  return { state, url: `http://127.0.0.1:${(server.address() as { port: number }).port}` }
}

test('a newer release is announced, and GitHub is asked once, not per visitor', { timeout: 20_000 }, async t => {
  const github = await releases(t, 'v99.10.0')
  const app = await boot(t, { releasesUrl: github.url })
  const version = await eventually(() => app.read('/api/version'), v => v.latest)
  assert.deepEqual(version, { current: packageJson.version, latest: '99.10.0' })
  await app.read('/api/version')
  assert.equal(github.state.asked, 1)
  assert.equal((await fetch(app.url + '/api/version')).status, 401)
})

test('the same, an older or an odd release announces nothing', { timeout: 20_000 }, async t => {
  for (const tag of ['v' + packageJson.version, 'v0.0.9', 'nightly', 'v99.0.0-beta.1']) {
    const github = await releases(t, tag)
    const app = await boot(t, { releasesUrl: github.url })
    await eventually(async () => github.state.asked, n => n === 1)
    await new Promise(resolve => setTimeout(resolve, 50))
    assert.deepEqual(await app.read('/api/version'), { current: packageJson.version }, tag)
  }
})

test('without a releases address nothing is asked', { timeout: 20_000 }, async t => {
  const app = await boot(t)
  assert.deepEqual(await app.read('/api/version'), { current: packageJson.version })
})
