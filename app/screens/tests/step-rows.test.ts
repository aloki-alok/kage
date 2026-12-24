import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { WorkStep } from '../../hub-client/chat.ts'
import { stepRows } from '../step-rows.ts'

const step = (n: number, text = `out ${n}`): WorkStep => ({ id: `s${n}`, tool: 'Bash', title: `step ${n}`, detail: '', result: { text, failed: false, images: 0 } })
const nine = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => step(n))

test('expanded steps show the last six and say how many more there are', () => {
  const { rows, hidden } = stepRows(nine, false)
  assert.deepEqual(rows.map(r => r.title), ['step 4', 'step 5', 'step 6', 'step 7', 'step 8', 'step 9'])
  assert.equal(hidden, 3)
})

test('show all lists every step and hides none', () => {
  const { rows, hidden } = stepRows(nine, true)
  assert.equal(rows.length, 9)
  assert.equal(hidden, 0)
})

test('a step keeps its whole output, not only the first line', () => {
  const { rows } = stepRows([step(1, 'line one\nline two\nline three')], false)
  assert.equal(rows[0]!.output, 'line one\nline two\nline three')
})
