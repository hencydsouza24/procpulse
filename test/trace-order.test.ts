import { test } from 'node:test'
import assert from 'node:assert/strict'
import { arrange, traceIds, withoutTraceIds } from '../web/lib/trace.ts'

const step = (id: string, parentId: string, start: number) => ({ id, parentId, start, duration: 1, service: 'a', kind: 'other' as const, name: id, failed: false })

test('steps are listed under the step that started them; a lost parent does not hide them', () => {
  const rows = arrange([step('query', 'handler', 3), step('orphan', 'gone', 9), step('root', '', 0), step('late', 'root', 5), step('handler', 'root', 1)])
  assert.deepEqual(rows.map(r => [r.id, r.depth]), [['root', 0], ['handler', 1], ['query', 2], ['late', 1], ['orphan', 0]])
})

test('trace IDs are found the way loggers write them, latest first', () => {
  const [a, b] = ['a'.repeat(32), 'b'.repeat(32)]
  assert.deepEqual(traceIds([`info: paid {"trace_id":"${a}","span_id":"x"}`, `traceId=${b} failed`, `again trace_id: ${a}`, 'md5 ' + 'c'.repeat(32)]), [a, b])
})

test('the IDs are hidden from a line, and nothing else is', () => {
  const ids = `"trace_id":"${'a'.repeat(32)}","span_id":"${'b'.repeat(16)}","trace_flags":"01"`
  assert.equal(withoutTraceIds(`info: paid {${ids}}`), 'info: paid')
  assert.equal(withoutTraceIds(`info: paid {"order":7,${ids}}`), 'info: paid {"order":7}')
  assert.equal(withoutTraceIds(`info: paid {${ids},"order":7}`), 'info: paid {"order":7}')
  assert.equal(withoutTraceIds('got {}, wanted {"a":1}'), 'got {}, wanted {"a":1}')
})
