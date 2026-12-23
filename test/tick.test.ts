import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tick } from '../web/lib/tick.ts'

test('only the characters that changed move, the way the number went', () => {
  assert.deepEqual(tick('1,284', '1,294'), { isUp: true, slots: [{ now: '1' }, { now: ',' }, { now: '2' }, { now: '9', old: '8' }, { now: '4' }] })
  assert.equal(tick('42%', '41%').isUp, false)
  // Digits no longer line up when the length changes, so everything arrives anew.
  assert.deepEqual(tick('99', '100').slots, [{ now: '1', old: '' }, { now: '0', old: '' }, { now: '0', old: '' }])
})
