import { test } from 'node:test'
import assert from 'node:assert/strict'
import { turnEnds } from '../turn-ends.ts'
import type { Task } from '../../core/task.ts'

const task = (ts: string, o: Partial<Task> = {}, channel = 'C0TEST1'): Task => ({
  type: 'task', content: 'Task from Sam: merge it', fromOwner: false,
  meta: { channel, thread_ts: '5.000', place: '#ops', permalink: '' }, origin: { channel, ts }, ...o,
})

function hub(posted = '') {
  const marks: string[] = [], said: string[] = [], told: string[] = []
  const mark = (name: string) => (t: Task) => { marks.push(`${name} ${t.origin.ts}`) }
  const ends = turnEnds({
    marks: { seen: mark('seen'), cut: mark('cut'), stopped: mark('stopped') }, posted: () => posted,
    say: (t, text) => said.push(`${t.meta.thread_ts} ${text}`), tellOwner: text => told.push(text),
  })
  return { ends, marks, said, told }
}

test('a finished turn nobody answered is marked seen', () => {
  const h = hub()
  h.ends.ended([task('6.000')])
  assert.deepEqual(h.marks, ['seen 6.000'])
})

test('cut turns get the failure mark each, and one line per thread', () => {
  const h = hub()
  h.ends.cut([task('6.000'), task('7.000')], 'failed')
  assert.deepEqual(h.marks, ['cut 6.000', 'cut 7.000'])
  assert.equal(h.said.length, 1)
  assert.match(h.said[0]!, /^5\.000 I did not finish this/)
})

test('a cut turn that already replied says the reply may be incomplete', () => {
  const h = hub('2026-12-10T10:00:00Z\tC0TEST1\t8.000\tbot\tC0TEST1:5.000\n')
  h.ends.cut([task('6.000')], 'failed')
  assert.match(h.said[0]!, /The reply above may be incomplete/)
})

test('a stop the owner asked for marks the message and posts nothing more', () => {
  const h = hub()
  h.ends.cut([task('6.000')], 'stopped')
  assert.deepEqual([h.marks, h.said, h.told], [['stopped 6.000'], [], []])
})

test('a cut turn from outside Slack reaches the owner, and a scheduled run says nothing per run', () => {
  const h = hub()
  h.ends.cut([task('6.000', {}, 'whatsapp'), task('', { scheduled: true, job: 'abc' })], 'failed')
  assert.deepEqual([h.marks, h.said], [[], []])
  assert.equal(h.told.length, 1)
  assert.match(h.told[0]!, /^#ops: I did not finish this/)
})
