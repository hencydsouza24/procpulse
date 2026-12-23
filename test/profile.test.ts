import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readProfile } from '../web/lib/profile.ts'
import { connected, eventually } from './helpers.ts'

const frame = (functionName: string, url = '', lineNumber = 0) => ({ functionName, url, lineNumber, columnNumber: 0, scriptId: '1' })

test('a CPU profile becomes a tree of time spent, without the idle part', () => {
  const profile = readProfile(JSON.stringify({
    nodes: [
      { id: 1, callFrame: frame('(root)'), children: [2, 5] },
      { id: 2, callFrame: frame('handle', 'file:///srv/app/server.js', 9), children: [3, 4] },
      { id: 3, callFrame: frame('render', 'file:///srv/app/node_modules/ejs/ejs.js', 4) },
      { id: 4, callFrame: frame('', 'node:internal/timers', 0) },
      { id: 5, callFrame: frame('(idle)') },
    ],
    // A delta is the time before its sample: a sample lasts until the next one, the last until the end.
    samples: [2, 3, 3, 4, 5], timeDeltas: [0, 1000, 2000, 3000, 1000], startTime: 0, endTime: 11000,
  }))
  assert.equal(profile.unit, 'ms')
  assert.equal(profile.total, 7)
  assert.equal(profile.idle, 4)
  const [handle] = profile.root.children
  assert.deepEqual([handle.name, handle.place, handle.origin, handle.self, handle.total], ['handle', '/srv/app/server.js:10', 'app', 1, 7])
  assert.deepEqual(handle.children.map(c => [c.name, c.origin, c.total]), [['render', 'package', 5], ['(anonymous)', 'node', 1]])
  assert.deepEqual(profile.top.map(f => [f.name, f.self]), [['render', 5], ['handle', 1], ['(anonymous)', 1]])
})

test('a heap profile becomes a tree of memory allocated; recursion is counted once', () => {
  const profile = readProfile(JSON.stringify({ head: { callFrame: frame('(root)'), selfSize: 0, children: [
    { callFrame: frame('walk', 'file:///srv/app/a.js', 0), selfSize: 100, children: [{ callFrame: frame('walk', 'file:///srv/app/a.js', 0), selfSize: 50, children: [] }] },
  ] } }))
  assert.equal(profile.unit, 'bytes')
  assert.equal(profile.total, 150)
  assert.deepEqual(profile.top.map(f => [f.name, f.self, f.total]), [['walk', 150, 150]])
})

test('anything else is refused with a reason', () => {
  for (const text of ['', 'null', '{"nodes":[]}', '{"head":{}}']) assert.throws(() => readProfile(text), /not a CPU or heap profile/, text)
})

test('an admin deletes a profile', async t => {
  const app = await connected(t)
  app.agent.send({ channel: 'profilings', payload: { process: { pm_id: 0, name: 'probe-app' }, data: { type: 'cpuprofile', data: '{"é":1}' } } })
  const [saved] = await eventually(() => app.read('/api/profiles'), p => p.length === 1)
  assert.equal(saved.size, 8)
  const remove = (cookie: string) => fetch(app.url + '/api/profile', { method: 'DELETE', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ id: saved.id }) })
  assert.equal((await remove(app.viewer)).status, 403)
  assert.equal((await remove(app.admin)).status, 200)
  assert.deepEqual(await app.read('/api/profiles'), [])
})
