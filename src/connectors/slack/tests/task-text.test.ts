import { test } from 'node:test'
import assert from 'node:assert/strict'
import { threadClock } from '../task-text.ts'
import { ADDED_BY_KAGE } from '../../../core/chat.ts'

const start = 1_700_000_000
const at = (seconds: number) => (start + seconds) * 1000

test('a task in an older thread says how long the thread has run', () => {
  assert.equal(threadClock(`${start}.000100`, at(25 * 60 + 10)), '(This thread started 25 min ago.)')
  assert.equal(threadClock(`${start}.000100`, at(3 * 3600 + 5 * 60)), '(This thread started 3 h 5 min ago.)')
})

test('a new thread, a top-level message or a bad timestamp adds no clock line', () => {
  assert.equal(threadClock(`${start}.000100`, at(30)), undefined)
  assert.equal(threadClock(undefined, at(3600)), undefined)
  assert.equal(threadClock('not-a-ts', at(3600)), undefined)
})

test('the clock line is cut from the ask the board and chat show', () => {
  const content = `Task from Owner: ship it\n${threadClock(`${start}.0`, at(600))}`
  assert.equal(content.split(ADDED_BY_KAGE)[0], 'Task from Owner: ship it')
})
