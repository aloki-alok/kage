import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Task } from '../../core/task.ts'
import { lostRuns } from '../lost-runs.ts'
import { openStore } from '../store.ts'

const MIN = 60_000, HOUR = 60 * MIN
const run = (job: string, o: Partial<Task> = {}): Task => ({
  type: 'task', content: `Scheduled run of job ${job}`, fromOwner: true, scheduled: true, job,
  meta: { channel: 'C1', thread_ts: '5.5', place: '#general', permalink: '' }, origin: { channel: 'C1', ts: '' }, ...o,
})

function world(store = openStore(':memory:')) {
  const sent: string[] = [], gone: string[] = [], jobs = new Set(['j1', 'j2'])
  const out: Task[] = []
  const lost = lostRuns({ store, scheduled: id => jobs.has(id), redeliver: (key, t) => { sent.push(`${key} ${t.job}`); out.push(t) }, gone: t => gone.push(t.job!), log: () => {}, note: () => 'NOTE' })
  return { store, sent, out, gone, jobs, lost }
}

test('a lost run goes out again after 5 minutes, once', () => {
  const w = world()
  w.lost.add('C1:5.5', [run('j1')], 0)
  w.lost.tick(4 * MIN)
  assert.deepEqual(w.sent, [])
  w.lost.tick(5 * MIN)
  w.lost.tick(6 * MIN)
  assert.deepEqual(w.sent, ['C1:5.5 j1'])
})

test('a step the owner approved goes out again when its job is gone by then', () => {
  const w = world()
  w.lost.add('C1:5.5', [run('j1', { ownerAnswer: true, id: 'a' }), run('j1', { ownerAnswer: true, id: 'b' }), run('j1')], 0)
  w.jobs.clear()
  w.lost.tick(5 * MIN)
  assert.deepEqual(w.out.map(t => t.id), ['a', 'b'])
})

test('a run that keeps failing is tried less often, and given up after 12 hours with one notice', () => {
  const w = world()
  w.lost.add('C1:5.5', [run('j1')], 0)
  let sent = 0
  for (let now = 0; now < 20 * HOUR; now += MIN) {
    w.lost.tick(now)
    if (w.sent.length > sent) { sent = w.sent.length; w.lost.add('C1:5.5', [run('j1')], now) }
  }
  assert.deepEqual(w.gone, ['j1'])
  assert.ok(sent >= 10 && sent <= 20, `${sent} tries`)
})

test('a later run of the same job that worked cancels the retry', () => {
  const w = world()
  w.lost.add('C1:5.5', [run('j1')], 0)
  w.lost.settled([run('j1')])
  w.lost.tick(HOUR)
  assert.deepEqual(w.sent, [])
})

test('a retry survives a restart, a removed job is dropped, and a one-time job still runs', () => {
  const before = world()
  before.lost.add('C1:5.5', [run('j1'), run('j2'), run('once1', { once: true })], 0)
  const after = world(before.store)
  after.jobs.delete('j2')
  after.lost.tick(5 * MIN)
  assert.deepEqual(after.sent, ['C1:5.5 j1', 'C1:5.5 once1'])
})

test('a retry cut short by a restart does not count against a failure days later', () => {
  const w = world()
  w.lost.add('C1:5.5', [run('j1')], 0)
  w.lost.tick(5 * MIN)
  w.lost.add('C1:5.5', [run('j1')], 48 * HOUR)
  assert.deepEqual(w.gone, [])
  w.lost.tick(48 * HOUR + 5 * MIN)
  assert.equal(w.sent.length, 2)
})

test('a job that keeps coming due in one long outage is given up too, however often it runs', () => {
  for (const every of [5, 15, 60, 90].map(m => m * MIN)) {
    const w = world()
    let sent = 0
    for (let now = 0; now <= 13 * HOUR; now += MIN) {
      w.lost.tick(now)
      const retried = w.sent.length > sent
      sent = w.sent.length
      if (retried || now % every === 0) w.lost.add('C1:5.5', [run('j1')], now)
    }
    assert.deepEqual(w.gone, ['j1'], `every ${every / MIN} minutes`)
  }
})

test("a person's lost message goes out again after 5 minutes, marked as run again, and a finished one is forgotten", () => {
  const w = world()
  const ask = (ts: string, o: Partial<Task> = {}): Task => ({ ...run('x', o), content: `Task from Sam: ${ts}`, scheduled: undefined, job: undefined, origin: { channel: 'C1', ts } })
  w.lost.add('C1:5.5', [ask('6.0'), ask('7.0', { reached: 'tools' })], 0)
  w.lost.tick(5 * MIN)
  assert.deepEqual(w.out.map(t => [t.content, t.resumed]), [['Task from Sam: 6.0', true], ['Task from Sam: 7.0\n\nNOTE', true]])
  w.lost.settled(w.out)
  w.lost.tick(60 * MIN)
  assert.equal(w.out.length, 2)
})

test('a scheduled run whose tools ran goes out with the note, and one that never reached Claude goes out as it was', () => {
  const w = world()
  w.lost.add('C1:5.5', [run('j1', { reached: 'tools' }), run('j2')], 0)
  w.lost.tick(5 * MIN)
  assert.deepEqual(w.out.map(t => [t.content, t.resumed]), [['Scheduled run of job j1\n\nNOTE', true], ['Scheduled run of job j2', undefined]])
})

test('an app message with no inbox row is forgotten once its rerun has finished', () => {
  const w = world()
  w.lost.add('mac:m1', [{ ...run('x'), scheduled: undefined, job: undefined, content: 'typed', since: 42, meta: { channel: 'mac', thread_ts: 'm1', place: 'the app', permalink: '' }, origin: { channel: 'mac', ts: '' } }], 0)
  w.lost.tick(5 * MIN)
  w.lost.settled(w.out)
  assert.equal(w.store.load('lost-runs'), undefined)
})
