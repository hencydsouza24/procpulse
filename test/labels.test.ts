import { test } from 'node:test'
import assert from 'node:assert/strict'
import { distinctLabels } from '../web/lib/labels.ts'

test('a legend leaves out the labels that every line shares', () => {
  assert.deepEqual(distinctLabels(['method=GET, status=200', 'method=GET, status=500']), ['status=200', 'status=500'])
  assert.deepEqual(distinctLabels(['method=GET']), ['method=GET'])
  assert.deepEqual(distinctLabels(['', 'queue=mail']), ['', 'queue=mail'])
})
