import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connected, eventually } from './helpers.ts'

/** Runs the real helper against the real server, with a stand-in pm2 that records its arguments. */
async function withHelper(t: any) {
  const app = await connected(t)
  const dir = mkdtempSync(join(tmpdir(), 'procpulse-helper-'))
  const calls = join(dir, 'calls')
  const env = (extra: object) => ({ status: 'online', exec_mode: 'cluster_mode', SECRET: 'hunter2', ...extra })
  const list = [0, 1].map(pm_id => ({ pm_id, name: 'probe-app', monit: { memory: 100 * 1024 * 1024 }, pm2_env: env({ max_memory_restart: 300 * 1024 * 1024, cron_restart: 0 }) }))
  list.push({ pm_id: 2, name: 'other', monit: { memory: 1 }, pm2_env: env({}) } as any)
  writeFileSync(join(dir, 'agent.json5'), JSON.stringify({ info_node: app.url, public_key: 'pub', secret_key: 'sec', machine_name: 'web-1' }))
  writeFileSync(join(dir, 'pm2'), `#!/usr/bin/env node
if (process.argv[2] === 'jlist') console.log(${JSON.stringify(JSON.stringify(list))})
else require('fs').appendFileSync(${JSON.stringify(calls)}, JSON.stringify(process.argv.slice(2)) + '\\n')
`)
  chmodSync(join(dir, 'pm2'), 0o755)
  const child = spawn(process.execPath, [join(import.meta.dirname, '../public/helper.mjs')], { env: { ...process.env, PM2_HOME: dir, PM2_BIN: join(dir, 'pm2') } })
  t.after(() => { child.kill(); rmSync(dir, { recursive: true }) })
  await eventually(() => app.read('/api/servers'), s => s[0].hasHelper)
  const save = async (settings: unknown) => (await app.post('/api/config', { server: 'web-1', id: 0, settings })).json() as any
  return { ...app, save, calls: () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : []) }
}

test('settings are read without the environment, and saved for every instance of the app', { timeout: 20_000 }, async t => {
  const app = await withHelper(t)
  const found = await app.read('/api/config?server=web-1&id=0')
  assert.deepEqual(found.data, { memoryMb: 300, maxRestarts: 16, restartDelay: 0, backoff: 0, killTimeout: 1600, cron: '', instances: 2, cluster: true })
  assert.ok(!JSON.stringify(found).includes('hunter2'))

  assert.equal((await app.save({ memoryMb: 512, maxRestarts: 5, cron: '0 3 * * *' })).ok, true)
  assert.deepEqual(app.calls(), [['restart', '0', '1', '--max-memory-restart', '512M', '--max-restarts', '5', '--cron-restart', '0 3 * * *']])
  const events = await app.read('/api/events')
  assert.ok(events.some((e: any) => e.type === 'action' && /settings .*512.* by root: done/.test(e.message)))
})

test('no limit is never sent as 0, which PM2 treats as always exceeded; scaling does not restart', { timeout: 20_000 }, async t => {
  const app = await withHelper(t)
  assert.equal((await app.save({ memoryMb: 0, cron: '', instances: 3 })).ok, true)
  assert.deepEqual(app.calls(), [
    ['restart', '0', '1', '--max-memory-restart', '1024G', '--cron-restart', '0'],
    ['scale', 'probe-app', '3'],
  ])
})

test('unsafe or senseless settings change nothing', { timeout: 20_000 }, async t => {
  const app = await withHelper(t)
  for (const settings of [{}, { memoryMb: 50 }, { memoryMb: '1; rm -rf /' }, { cron: '--update-env' }, { instances: 0 }, { maxRestarts: 5, nodeArgs: '--inspect' }, null]) {
    const result = await app.save(settings)
    assert.equal(result.ok, false, JSON.stringify(settings))
    assert.ok(result.message)
  }
  assert.deepEqual(app.calls(), [])
  assert.equal((await fetch(app.url + '/api/config?server=web-1&id=0', { headers: { cookie: app.viewer } })).status, 403)
  assert.equal((await app.post('/api/config', { server: 'web-1', id: 0, settings: { maxRestarts: 5 } }, app.viewer)).status, 403)
})
