import { test } from 'node:test'
import assert from 'node:assert/strict'
import { taskText, threadClock } from '../task-text.ts'
import { ADDED_BY_KAGE } from '../../../core/chat.ts'
import type { Directory } from '../directory.ts'

const start = 1_700_000_000
const at = (seconds: number) => (start + seconds) * 1000
const reply = { ts: `${start + 900}.000200`, thread_ts: `${start}.000100` }

test('a task in an older thread says how long the thread has run', () => {
  assert.equal(threadClock(reply, at(25 * 60 + 10)), '(This thread started 25 min ago.)')
  assert.equal(threadClock(reply, at(3 * 3600 + 5 * 60)), '(This thread started 3 h 5 min ago.)')
})

test('a new thread, a top-level message, a thread parent or a bad timestamp adds no clock line', () => {
  assert.equal(threadClock(reply, at(30)), undefined)
  assert.equal(threadClock({ ts: `${start}.000100` }, at(3600)), undefined)
  assert.equal(threadClock({ ts: `${start}.000100`, thread_ts: `${start}.000100` }, at(3600)), undefined)
  assert.equal(threadClock({ ts: '1.1', thread_ts: 'not-a-ts' }, at(3600)), undefined)
})

test('the task header carries the clock line, and the ask the board and chat show drops it', async () => {
  const who = { ids: { owner: 'UOWNERTEST', bot: 'UBOTTEST', botDm: 'DTEST', name: 'kage', teammates: [] }, dir: {} as Directory, ownerName: 'Owner' }
  const m = { channel: 'CTEST', user: 'UOWNERTEST', ts: '1.1', thread_ts: `${Math.floor(Date.now() / 1000) - 600}.000100` }
  const content = await taskText(who, m, 'ship it', { trusted: false, asked: false, saved: '', context: '' })
  assert.match(content, /\(This thread started 10 min ago\.\)/)
  assert.equal(content.split(ADDED_BY_KAGE)[0], 'Task from Owner: ship it')
})
