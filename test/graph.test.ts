import { test } from 'node:test'
import assert from 'node:assert/strict'
import { arrangeMap } from '../web/lib/graph.ts'

const place = (ids: string[], edges: [string, string][]) =>
  Object.fromEntries(arrangeMap(ids.map(id => ({ id })), edges.map(([from, to]) => ({ from, to }))).places)

test('everything stands one step right of its furthest caller', () => {
  const at = place(['app web', 'app orders', 'app mail', 'database redis', 'external x.example'],
    [['app web', 'app orders'], ['app orders', 'app mail'], ['app web', 'database redis'], ['app mail', 'external x.example']])
  assert.deepEqual(['app web', 'app orders', 'app mail', 'database redis', 'external x.example'].map(id => at[id].column), [0, 1, 2, 1, 3])
  assert.notEqual(at['database redis'].row, at['app orders'].row)
})

test('apps that call each other in a circle still get a place', () => {
  const at = place(['app a', 'app b'], [['app a', 'app b'], ['app b', 'app a']])
  assert.notDeepEqual(at['app a'], at['app b'])
})
