import { test } from 'node:test'
import assert from 'node:assert/strict'
import { threadNotices } from '../thread-notices.ts'
import { unanswered } from '../../core/ledgers.ts'
import type { Task } from '../../core/task.ts'

const task: Task = { type: 'task', content: 'x', fromOwner: false, meta: { channel: 'C0TEST1', thread_ts: '5.000', place: '#ops', permalink: '' }, origin: { channel: 'C0TEST1', ts: '6.000' } }

test('a note that a turn is quiet does not count as an answer to the request', async () => {
  const rows: string[] = []
  const client = { chat: { postMessage: async () => ({ ts: '8.000' }) } } as never
  const notices = threadNotices({ title: 'Kage', side: () => ({ bot: client, user: client, off: false }), say: () => {}, ledgers: { add: (_table, cells) => { rows.push(['2026-12-10T10:00:00Z', ...cells].join('\t')) } }, emit: () => {} })
  notices.sayStillOpen(task, 'still here')
  await new Promise(r => setImmediate(r))
  assert.equal(rows.length, 1)
  assert.equal(unanswered([task], rows.join('\n')).length, 1)
})
