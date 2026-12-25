import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore } from '../store.ts'
import { jobRan, jobSkipped } from '../monitor-health.ts'
import { scheduleRowsIn } from '../schedule-list.ts'

test('jobs report blocked checks without exposing scripts, changing state or running a probe', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'kage-jobs-')), 'hub.db')
  const store = openStore(path)
  const states = [{ fails: 0, refused: 'changed or missing: private-file' }, { fails: 3 }, { fails: 0, undelivered: true as const }, { fails: 0 }]
  states.forEach((state, i) => {
    store.addSchedule({ id: String(i), key: 'dm', fromOwner: true, cron: '0 9 * * *', prompt: 'check', recurring: true, created: i, lastFired: 0 })
    store.setJobState(String(i), state)
  })
  const list = () => scheduleRowsIn(path, () => 'Main chat', Date.now())
  const rows = list()
  assert.deepEqual(rows.map(r => r.issue?.kind), ['probe-refused', 'probe-failed', 'undelivered', undefined])
  assert.ok(!JSON.stringify(rows).includes('private-file'))
  assert.deepEqual(states.map((_, i) => store.jobState(String(i))), states)
  store.setJobState('0', { fails: 0 })
  assert.equal(list()[0]?.issue, undefined)
  store.close()
})

test('the next check shows a retry time, then stops claiming a future run until recovery', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'kage-check-')), 'hub.db')
  const store = openStore(path)
  const now = Date.now(), after = now + 60000
  store.addSchedule({ id: 'check', key: 'dm', appReply: true, fromOwner: true, cron: '0 9 * * *', prompt: 'check', recurring: false, created: now, lastFired: 0 })
  const list = () => scheduleRowsIn(path, () => 'Main chat', now)
  store.setJobState('check', { fails: 0, appRetry: { attempts: 1, after } })
  const [waiting] = list()
  assert.equal(waiting?.issue?.kind, 'retrying')
  assert.equal(waiting?.next, new Date(after).toISOString())
  store.setJobState('check', { fails: 0, appRetry: { attempts: 3 } })
  const [stopped] = list()
  assert.equal(stopped?.issue?.kind, 'undelivered')
  assert.equal(stopped?.next, null)
  store.removeSchedule('check')
  assert.deepEqual(list(), [])
  store.close()
})

test('an unanswered follow-up shows the source and stops predicting future runs', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'kage-follow-')), 'hub.db')
  const store = openStore(path)
  const now = Date.now()
  store.addSchedule({ id: 'check', key: 'dm', appReply: true, fromOwner: true, cron: '0 9 * * *', prompt: 'check', recurring: false, created: now, lastFired: 0 },
    { fails: 0, follow: { event: 'change', source: 'queue', baseline: 'private', sentAt: now } })
  const row = (time: number) => scheduleRowsIn(path, () => 'Main chat', time)[0]!
  assert.equal(row(now).trigger, 'change from queue')
  assert.equal(row(now).next, null)
  assert.equal(row(now).issue, undefined)
  assert.match(row(now + 16 * 60000).issue!.message, /Review the chat/)
  assert.ok(!JSON.stringify(row(now)).includes('private'))
  store.close()
})

test('a job row carries its last good run, and the failures and skips since', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'kage-runs-')), 'hub.db')
  const store = openStore(path)
  store.addSchedule({ id: 'r', key: 'dm', fromOwner: true, cron: '0 9 * * *', prompt: 'report', recurring: true, created: 0, lastFired: 0 })
  assert.equal(scheduleRowsIn(path, () => 'Main chat', 0)[0]!.lastSuccess, null)
  store.setJobState('r', { fails: 0, runs: { okAt: Date.parse('2026-12-01T09:00:00Z'), failed: 2, skipped: 1 } })
  const [row] = scheduleRowsIn(path, () => 'Main chat', 0)
  assert.deepEqual([row!.lastSuccess, row!.failedInARow, row!.skipped], ['2026-12-01T09:00:00.000Z', 2, 1])
  assert.equal(row!.lastFailure, null)
  store.setJobState('r', { fails: 0, runs: { badAt: Date.parse('2026-12-02T09:00:00Z'), failed: 1, skipped: 0 } })
  assert.equal(scheduleRowsIn(path, () => 'Main chat', 0)[0]!.lastFailure, '2026-12-02T09:00:00.000Z')
  store.close()
})

test('a run the computer slept through is listed as missed, and a later failure is not', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'kage-missed-')), 'hub.db')
  const store = openStore(path), at = (day: number) => Date.parse(`2026-12-0${day}T09:00:00Z`)
  store.addSchedule({ id: 'r', key: 'dm', fromOwner: true, cron: '0 9 * * *', prompt: 'report', recurring: true, created: 0, lastFired: 0 })
  const row = () => { const { lastFailure, lastMissed } = scheduleRowsIn(path, () => 'Main chat', 0)[0]!; return [lastFailure, lastMissed] }
  jobRan(store, 'r', true, at(1))
  assert.deepEqual(row(), [null, null])
  jobSkipped(store, 'r', 3, at(2))
  assert.deepEqual(row(), ['2026-12-02T09:00:00.000Z', '2026-12-02T09:00:00.000Z'])
  jobRan(store, 'r', false, at(3))
  assert.deepEqual(row(), ['2026-12-03T09:00:00.000Z', '2026-12-02T09:00:00.000Z'])
  store.close()
})
