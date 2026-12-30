import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openStore } from '../store.ts'
import { scheduler } from '../scheduler.ts'

const job = { key: 'C0TEST1:5.5', prompt: 'private job', cron: '0 9 * * *', fromOwner: false, recurring: true, lastFired: 0 }

function setup() {
  const store = openStore(':memory:')
  store.seen(job.key, { connector: 'slack', chat: 'C0TEST1', thread: '5.5', kind: 'channel' }, '#ops', 0)
  const told: string[] = []
  const schedules = scheduler({ hide: (s: string) => s,
    store, failed: () => {}, deliver: () => 'sent', ready: () => 'ready', trusted: () => false, owner: text => told.push(text),
    job: { end: () => {}, freshEvery: () => 0, carryCount: () => 0, carryChars: () => 0, laneDefault: () => false, posted: () => '', project: '/nowhere' },
  })
  return { store, schedules, told }
}

test('the owner hears once when a job reaches its end date', () => {
  const t = setup(), ends = new Date(2026, 11, 18).getTime()
  t.store.addSchedule({ ...job, id: 'watch', created: ends - 3_600_000, ends })
  t.schedules.tick(ends + 60_000)
  t.schedules.tick(ends + 120_000)
  assert.deepEqual(t.told, ['Job watch in #ops reached its end date (2026-12-17), so it will not run again.'])
})

test('runs missed beyond the catch-up window count as skipped', () => {
  const t = setup(), now = new Date(2026, 11, 20, 23, 0).getTime()
  t.store.addSchedule({ ...job, id: 'daily', created: now - 3 * 86400000 })
  t.schedules.tick(now)
  assert.equal(t.store.jobState('daily').runs?.skipped, 3)
})
