import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connected, eventually, peer } from './helpers.ts'

const helper = join(import.meta.dirname, '../public/helper.mjs')
const run = (home: string, ...args: string[]) => spawnSync(process.execPath, [helper, ...args], { env: { ...process.env, PM2_HOME: home }, encoding: 'utf8', timeout: 5000 })

test('the helper explains what to do instead of crashing', t => {
  const home = mkdtempSync(join(tmpdir(), 'procpulse-home-'))
  t.after(() => rmSync(home, { recursive: true }))
  const unlinked = run(home)
  assert.equal(unlinked.status, 1)
  assert.match(unlinked.stderr, /pm2 link/)
  assert.doesNotMatch(unlinked.stderr, /ENOENT|at .*helper\.mjs/)
  writeFileSync(join(home, 'agent.json5'), '{"public_key":"a"}')
  assert.match(run(home).stderr, /pm2 link/)
  const help = run(home, '--help')
  assert.equal(help.status, 0)
  assert.match(help.stdout, /pm2 start .*--name procpulse-helper/)
})

test('an outdated helper is reported, the current one is not', { timeout: 20_000 }, async t => {
  const app = await connected(t)
  const state = async () => (await app.read('/api/servers'))[0]
  assert.equal((await state()).helperOutdated, false)
  const old = await peer(t, app.url, { 'x-procpulse-role': 'helper' })
  await eventually(state, s => s.hasHelper && s.helperOutdated)
  old.send({ type: 'hello', hash: createHash('sha256').update(readFileSync(helper)).digest('hex') })
  await eventually(state, s => s.hasHelper && !s.helperOutdated)
})
