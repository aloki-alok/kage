import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openStore } from '../store.ts'
import { jobRan, jobSkipped, monitorHealth, reportHint, sentToKagelet } from '../monitor-health.ts'
import { recordReport } from '../follow-ups.ts'

const now = Date.parse('2026-12-10T10:00:00Z')
const id = 'kagelet-queue', key = 'dm#side-kagelet-queue'
const job = { id, key, prompt: 'private job', cron: '* * * * *', fromOwner: false, recurring: true, created: now - 86400000, lastFired: now }

test('a missing report prompts the next scheduled run before escalating once, and only its own report resets it', () => {
  const store = openStore(':memory:')
  store.addSchedule(job)
  const notes: string[] = []
  const check = () => monitorHealth(store, now, 3, text => { notes.push(text); return true })
  sentToKagelet(store, key, 'other')
  sentToKagelet(store, key, id, true)
  assert.equal(reportHint(store, job), '')
  sentToKagelet(store, key, id)
  assert.match(reportHint(store, job), /report/)
  sentToKagelet(store, key, id)
  check()
  assert.deepEqual(notes, [])
  sentToKagelet(store, key, id)
  recordReport(store, 'dm#side-kagelet-other')
  monitorHealth(store, now, 3, () => assert.fail('still busy'), () => true)
  check(); check()
  assert.equal(notes.length, 1)
  assert.match(notes[0]!, /queue.*3.*report/)
  recordReport(store, key)
  assert.equal(reportHint(store, job), '')
  check(); check()
  assert.equal(notes.length, 2)
  assert.match(notes[1]!, /queue.*reported/)
  store.close()
})

test('persistent problems share one private note and require fresh proof to clear', () => {
  const store = openStore(':memory:')
  const notes: string[] = []
  const check = (ok = true) => monitorHealth(store, now, 2, text => { if (ok) notes.push(text); return ok })
  const trigger = { kind: 'probe' as const, probe: { command: 'private-command', pins: {}, ignore: [], reads: [], writes: [] } }
  for (const name of ['stopped', 'failing', 'old']) {
    store.addSchedule({ ...job, key: 'C1:1', id: name, trigger, lastFired: name === 'old' ? now - 10 * 86400000 : now })
    store.setJobState(name, name === 'failing' ? { fails: 3 } : { fails: 0, refused: 'private-path' })
  }
  check(false)
  store.setJobState('failing', { fails: 4 })
  check(); check()
  assert.equal(notes.length, 1)
  assert.match(notes[0]!, /stopped/)
  assert.match(notes[0]!, /failing/)
  assert.doesNotMatch(notes[0]!, /private|old/)
  store.removeSchedule('stopped')
  store.setJobState('failing', { ...store.jobState('failing'), fails: 0 })
  check()
  assert.equal(notes.length, 1)
  store.setJobState('failing', { ...store.jobState('failing'), fp: 'new' })
  check(); check()
  assert.equal(notes.length, 2)
  assert.match(notes[1]!, /failing.*succeeded/)
  assert.doesNotMatch(notes[1]!, /stopped/)
  store.close()
})

const day = 86400000

test('a job already told it can never run gets no second notice for its skipped runs', () => {
  const store = openStore(':memory:')
  store.addSchedule({ id: 'dead', key: 'C1:1', prompt: 'p', cron: '0 9 * * *', fromOwner: false, recurring: true, created: 0, lastFired: now - day })
  store.setJobState('dead', { fails: 0, toldNeverRuns: true })
  jobSkipped(store, 'dead', 1, now - 8 * day)
  jobSkipped(store, 'dead', 1, now - day)
  const notes: string[] = []
  monitorHealth(store, now, 0, text => { notes.push(text); return true })
  assert.deepEqual(notes, [])
})

test('a clock job with no good run for 7 days is told once, and a good run starts the count again', () => {
  const store = openStore(':memory:')
  store.addSchedule({ id: 'report', key: 'C1:1', prompt: 'private job', cron: '0 9 * * *', fromOwner: true, recurring: true, created: 0, lastFired: now - day })
  const notes: string[] = []
  const check = (at: number) => monitorHealth(store, at, 0, text => { notes.push(text); return true })
  jobRan(store, 'report', true, now - 9 * day)
  check(now)
  jobRan(store, 'report', false, now - 8 * day)
  jobSkipped(store, 'report', 2, now - day)
  check(now - 2 * day)
  assert.deepEqual(notes, [])
  check(now); check(now)
  assert.deepEqual(notes, ['Job report has not succeeded for 7 days: 1 run failed and 2 were skipped. Check it with `kage schedule list`.'])
  assert.deepEqual(store.jobState('report').runs, { okAt: now - 9 * day, badSince: now - 8 * day, badAt: now - day, missedAt: now - day, failed: 1, skipped: 2, told: true })
  jobRan(store, 'report', true, now)
  assert.deepEqual(store.jobState('report').runs, { okAt: now, failed: 0, skipped: 0 })
  check(now + 8 * day)
  assert.equal(notes.length, 1)
  store.close()
})

test('a job that ran again after its last bad run, with no result Kage can see, is not called failing', () => {
  const store = openStore(':memory:'), notes: string[] = []
  store.addSchedule({ id: 'probe', key: 'C1:1', prompt: 'private job', cron: '0 9 * * *', fromOwner: true, recurring: true, created: 0, lastFired: now - 3600_000 })
  jobSkipped(store, 'probe', 1, now - 8 * day)
  monitorHealth(store, now, 0, text => { notes.push(text); return true })
  assert.equal(notes.length, 0)
  jobRan(store, 'probe', false, now - 1800_000)
  monitorHealth(store, now, 0, text => { notes.push(text); return true })
  assert.equal(notes.length, 1)
  store.close()
})
