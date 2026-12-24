import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boot } from './helpers.ts'

test('a page address opens the app; unknown files and API paths do not', { timeout: 20_000 }, async t => {
  const app = await boot(t)
  const status = async (path: string) => (await fetch(app.url + path)).status
  const home = await fetch(app.url + '/')
  assert.equal(home.status, 200, 'build the UI first: npm run build')
  const html = await home.text()
  for (const path of ['/alerts', '/status', '/process/web-1/0?tab=logs', '/process/my.server/0']) assert.equal(await (await fetch(app.url + path)).text(), html, path)
  assert.equal(await status('/assets/missing.js'), 404)
  assert.equal(await status('/api/nothing'), 401)
  assert.equal(await status('/helper.mjs'), 200)
})
