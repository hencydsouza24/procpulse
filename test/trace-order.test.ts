import { test } from 'node:test'
import assert from 'node:assert/strict'
import { arrange } from '../web/lib/trace.ts'

const step = (id: string, parentId: string, start: number) => ({ id, parentId, start, duration: 1, service: 'a', kind: 'other' as const, name: id, failed: false })

test('steps are listed under the step that started them; a lost parent does not hide them', () => {
  const rows = arrange([step('query', 'handler', 3), step('orphan', 'gone', 9), step('root', '', 0), step('late', 'root', 5), step('handler', 'root', 1)])
  assert.deepEqual(rows.map(r => [r.id, r.depth]), [['root', 0], ['handler', 1], ['query', 2], ['late', 1], ['orphan', 0]])
})
