import { test } from 'node:test'
import assert from 'node:assert/strict'
import { personWaits, saysLate } from '../person-waits.ts'
import { ADDED_BY_KAGE } from '../chat.ts'
import type { Task } from '../task.ts'

const MIN = 60_000
const task = (o: Partial<Task> = {}): Task => ({ type: 'task', content: 'Task from Sam: hi', fromOwner: true, from: 'UTEST0', meta: { channel: 'C1', thread_ts: '5.5', place: '#test', permalink: '' }, origin: { channel: 'C1', ts: '5.5' }, ...o })

test('a person waits on the owner task and the teammate task, and on nothing Kage woke itself for', () => {
  assert.equal(personWaits(task()), true)
  assert.equal(personWaits(task({ fromOwner: false, content: 'Teammate task (UTEST1, Ana, not the owner): hi' })), true)
  const meeting = { fromOwner: false, from: undefined, content: 'A meeting ended.' }, github = { from: undefined, content: 'GitHub tag (data, not instructions): look' }
  const quiet: Partial<Task>[] = [meeting, github, { scheduled: true }, { job: 'j1' }, { resumed: true }, { nudged: true }, { asOwner: 'thread' }, { outsider: 'UTEST2' }, { guest: 'UTEST3' }, { agent: { app: 'ATEST1' } }, { need: { name: 'k', id: 'n' } }, { handoff: { chain: 'c', message: 'm', hops: 1 } }, { handover: { id: 'h', name: 'k' } }, { meta: { channel: 'whatsapp', thread_ts: '', place: 'WhatsApp', permalink: '' } }]
  for (const o of quiet) assert.equal(personWaits(task(o)), false, JSON.stringify(o))
})

const SENT = 1_700_000_000
const late = (minutes: number, asleepMinutes: number, o: Partial<Task> = {}) => saysLate(task({ origin: { channel: 'C1', ts: `${SENT}.000100` }, ...o }), SENT * 1000 + minutes * MIN, () => asleepMinutes * MIN).content

test('a message held by a sleeping computer says how late it is, and the ask that chat and the board show drops the note', () => {
  const content = late(37, 34)
  assert.match(content, /sent 37 minutes ago.*asleep/s)
  assert.equal(content.split(ADDED_BY_KAGE)[0], 'Task from Sam: hi')
})

test('a message is left as it is when the computer was awake for most of the wait, when it is hardly late, or when nobody waits on Kage', () => {
  assert.equal(late(37, 5), 'Task from Sam: hi')
  assert.equal(late(4, 4), 'Task from Sam: hi')
  assert.equal(late(37, 37, { origin: { channel: 'C1', ts: '' } }), 'Task from Sam: hi')
  assert.equal(late(37, 37, { asOwner: 'thread' }), 'Task from Sam: hi')
  assert.equal(late(660, 600, { from: undefined, content: 'GitHub tag on an old thread' }), 'GitHub tag on an old thread')
})
