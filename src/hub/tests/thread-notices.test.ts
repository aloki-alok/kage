import { test } from 'node:test'
import assert from 'node:assert/strict'
import { threadNotices } from '../thread-notices.ts'
import { unanswered } from '../../core/ledgers.ts'
import type { Task } from '../../core/task.ts'

const task: Task = { type: 'task', content: 'x', fromOwner: false, meta: { channel: 'C0TEST1', thread_ts: '5.000', place: '#ops', permalink: '' }, origin: { channel: 'C0TEST1', ts: '6.000' } }

test('a note that a turn is quiet does not count as an answer to the request', async () => {
  const rows: string[] = []
  const client = { chat: { postMessage: async () => ({ ts: '8.000' }) } } as never
  const notices = threadNotices({ hide: (s: string) => s, title: 'Kage', side: () => ({ bot: client, user: client, off: false }), say: () => {}, where: t => t.meta.place, ledgers: { add: (_table, cells) => { rows.push(['2026-12-10T10:00:00Z', ...cells].join('\t')) } }, emit: () => {}, over: () => {} })
  notices.sayStillOpen(task, 'still here')
  await new Promise(r => setImmediate(r))
  assert.equal(rows.length, 1)
  assert.equal(unanswered([task], rows.join('\n')).length, 1)
})

test('a notice Slack refuses goes to the owner, with the place it was for', async () => {
  const told: string[] = []
  const client = { chat: { postMessage: async () => { throw Object.assign(new Error('x'), { data: { error: 'is_archived' } }) } } } as never
  for (const off of [false, true]) {
    const notices = threadNotices({ hide: (s: string) => s, title: 'Kage', side: () => ({ bot: client, user: client, off }), say: text => { told.push(text) }, where: t => t.meta.place, ledgers: { add: () => {} }, emit: () => {}, over: () => {} })
    notices.sayInThread('C0TEST1:5.000', task, 'I could not finish this.')
    await new Promise(r => setTimeout(r, 5))
  }
  assert.equal(told.length, 2)
  for (const text of told) assert.match(text, /#ops.*I could not finish this\./s)
})

test('a notice for a chat outside Slack is not reported as refused by Slack', async () => {
  const told: string[] = []
  const client = { chat: { postMessage: async () => { throw new Error('channel_not_found') } } } as never
  const notices = threadNotices({ hide: (s: string) => s, title: 'Kage', side: () => ({ bot: client, user: client, off: false }), say: text => { told.push(text) }, where: t => t.meta.place, ledgers: { add: () => {} }, emit: () => {}, over: () => {} })
  notices.sayInThread('mac:m1', { ...task, meta: { ...task.meta, channel: 'mac' } }, 'Paused.')
  await new Promise(r => setTimeout(r, 5))
  assert.deepEqual(told, [])
})

test('a notice for an email or a WhatsApp task goes to the owner, never to a Slack channel of that name', async () => {
  const told: string[] = [], posted: string[] = []
  const client = { chat: { postMessage: async (m: { channel: string }) => { posted.push(m.channel); return { ts: '8.000' } } } } as never
  const notices = threadNotices({ hide: (s: string) => s, title: 'Kage', side: () => ({ bot: client, user: client, off: false }), say: text => { told.push(text) }, where: t => `the ${t.meta.channel} chat "Sam"`, ledgers: { add: () => {} }, emit: () => {}, over: () => {} })
  for (const channel of ['whatsapp', 'email']) notices.postNotice(`${channel}:x`, { ...task, meta: { ...task.meta, channel, place: `${channel} chat` } }, 'Paused until 5 pm.', 'limit')
  await new Promise(r => setTimeout(r, 5))
  assert.deepEqual([told, posted], [['the whatsapp chat "Sam": Paused until 5 pm.', 'the email chat "Sam": Paused until 5 pm.'], []])
})

test('each task a hook drops is over, and not done', () => {
  const over: [Task, boolean][] = [], client = { chat: { postMessage: async () => ({ ts: '8.000' }) } } as never
  const notices = threadNotices({ hide: (s: string) => s, title: 'Kage', side: () => ({ bot: client, user: client, off: false }), say: () => {}, where: t => t.meta.place, ledgers: { add: () => {} }, emit: () => {}, over: (t, well) => { over.push([t, well]) } })
  const second = { ...task, content: 'y' }
  notices.dropped('C0TEST1:5.000', [task, second], 'too costly', 'dropped_by_hook')
  assert.deepEqual(over, [[task, false], [second, false]])
})
