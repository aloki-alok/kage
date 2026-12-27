import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openStore } from '../store.ts'
import { openTurns } from '../open-turns.ts'
import type { Task } from '../../core/task.ts'

const task = (ts: string, o: Partial<Task> = {}): Task => ({
  type: 'task', content: 'Task from Sam: deploy it', fromOwner: false, said: 'deploy it',
  meta: { channel: 'C0TEST1', thread_ts: '5.000', place: '#ops', permalink: '' }, origin: { channel: 'C0TEST1', ts }, ...o,
})
const KEY = 'C0TEST1:5.000'

test('a turn that never ended survives a restart without its text, and is taken only once', () => {
  const store = openStore(':memory:')
  const before = openTurns(store)
  before.sent(KEY, task('6.000'), 100)
  before.opened(KEY, task('6.000'), 200)
  before.opened(KEY, task('7.000'), 300)
  before.opened(KEY, task('8.000'), 300)
  before.closed([task('8.000')])
  const rows = openTurns(store).take()
  assert.deepEqual(rows.map(r => [r.key, r.task.origin.ts, r.at, !!r.sent]), [[KEY, '6.000', 100, true], [KEY, '7.000', 300, false]])
  assert.doesNotMatch(JSON.stringify(rows), /deploy it/)
  assert.deepEqual(openTurns(store).take(), [])
})

test('a kagelet hand-off is not a turn to resume', () => {
  const store = openStore(':memory:')
  const turns = openTurns(store)
  turns.opened(KEY, task('6.000', { handoff: { chain: 'c', message: 'm', hops: 1 } }), 0)
  turns.opened(KEY, task('6.000', { need: { name: 'n', id: 'i' } }), 0)
  turns.opened(KEY, task('6.000', { scheduled: true, handover: { id: 'h', name: 'n' } }), 0)
  turns.opened(KEY, task('6.000', { scheduled: true, handover: { id: 'h', name: 'n', back: 'a result' } }), 0)
  assert.deepEqual(turns.take(), [])
})

test('a turn resumed after one restart is never taken for unread at the next, even before its session connects', () => {
  const store = openStore(':memory:')
  openTurns(store).opened(KEY, task('6.000', { resumed: true }), 100)
  assert.deepEqual(openTurns(store).take().map(r => r.sent), [true])
})

test('only turns left from before the start are taken, and they stay saved until then', () => {
  const store = openStore(':memory:')
  openTurns(store).sent(KEY, task('6.000'), 100)
  const turns = openTurns(store), left = turns.left()
  assert.equal(openTurns(store).left().length, 1, 'a crash while starting loses nothing')
  turns.opened(KEY, task('7.000'), 200)
  assert.deepEqual(turns.take(left).map(r => r.task.origin.ts), ['6.000'])
  assert.deepEqual(turns.left().map(r => r.task.origin.ts), ['7.000'])
})

test('a reminder that runs once is remembered until it ends, because its schedule is already gone', () => {
  const store = openStore(':memory:'), once = task('', { scheduled: true, job: 'abc', once: true })
  openTurns(store).opened(KEY, once, 100)
  assert.deepEqual(openTurns(store).left().map(r => r.task.job), ['abc'])
  openTurns(store).closed([once])
  assert.deepEqual(openTurns(store).left(), [])
})

test('app messages and scheduled runs left open are found after a crash, and one that ended is not', () => {
  const store = openStore(':memory:'), before = openTurns(store)
  const app = (content: string) => task('', { content, meta: { channel: 'mac', thread_ts: 'm1', place: 'the Mac app', permalink: '' }, origin: { channel: 'mac', ts: '' } })
  before.sent('mac:m1', app('one'), 100)
  before.opened('mac:m1', app('two'), 100)
  const three = app('three')
  before.sent('mac:m1', three, 100)
  before.closed([{ ...three, content: 'three, with a rerun note' }])
  before.sent(KEY, task('', { scheduled: true, job: 'abc' }), 100)
  const rows = openTurns(store).take()
  assert.deepEqual(rows.map(r => [r.key, r.task.job, !!r.sent]), [['mac:m1', undefined, true], ['mac:m1', undefined, false], [KEY, 'abc', true]])
  assert.doesNotMatch(JSON.stringify(rows), /one|two/)
  assert.deepEqual(openTurns(store).left(), [])
})

test('the words kept for an unread app message go with its row, and are not kept past the inbox expiry', () => {
  const store = openStore(':memory:'), turns = openTurns(store)
  const app = { type: 'task' as const, content: 'typed in the app', fromOwner: true, meta: { channel: 'mac', thread_ts: 'm1', place: 'the app', permalink: '' }, origin: { channel: 'mac', ts: '' } }
  turns.opened('mac:m1', app, 1000)
  const [row] = turns.left()
  assert.equal(turns.text(row!.id, 1000), 'typed in the app')
  assert.equal(turns.text(row!.id, 1000 + 8 * 86_400_000), undefined)
  turns.take()
  assert.doesNotMatch(JSON.stringify([store.load('open-turns') ?? {}, store.load('open-turn-text') ?? {}]), /typed in the app/)
})
