import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tsvRow } from '../../core/ledgers.ts'
import { costRecorder, openLedgers } from '../../runtime/ledger.ts'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { openStore } from '../../runtime/store.ts'
import { jobBudget } from '../job-budget.ts'

const at = (s: string) => new Date(s).getTime()
const row = (when: string, usd: string) => tsvRow([new Date(at(when)).toISOString(), 'C0TEST1:5.5#side-job-ab12cd34', usd, usd])

function setup(cap: number | null | undefined) {
  const told: string[] = [], since: number[] = [], o = { cap, costs: '' }
  const b = jobBudget({ cap: () => o.cap, costs: from => { since.push(from); return o.costs }, tell: t => told.push(t), store: openStore(':memory:') })
  return { b, o, told, since }
}

test('jobs run under the daily budget, and with no budget set they always run', () => {
  const t = setup(2)
  t.o.costs = row('2026-11-06T09:00:00', '1.5')
  assert.equal(t.b.held(at('2026-11-06T10:00:00')), false)
  const off = setup(undefined)
  off.o.costs = row('2026-11-06T09:00:00', '99')
  assert.equal(off.b.held(at('2026-11-06T10:00:00')), false)
  assert.deepEqual([...t.told, ...off.told], [])
})

test('at the budget jobs are held for the rest of the day, the owner hears once, and the next day they run', () => {
  const t = setup(2)
  t.o.costs = row('2026-11-06T09:00:00', '1.5') + row('2026-11-06T11:00:00', '0.6')
  assert.equal(t.b.held(at('2026-11-06T12:00:00')), true)
  assert.equal(t.b.held(at('2026-11-06T18:00:00')), true)
  assert.equal(t.told.length, 1)
  assert.match(t.told[0]!, /\$2\.10 today.*\$2\.00.*jobs\.dailyUsd.*midnight/)
  assert.equal(t.b.held(at('2026-11-07T00:00:30')), false)
  assert.deepEqual([...new Set(t.since)], [at('2026-11-06T00:00:00'), at('2026-11-07T00:00:00')])
  t.o.costs += row('2026-11-07T08:00:00', '2')
  assert.equal(t.b.held(at('2026-11-07T09:00:00')), true)
  assert.equal(t.told.length, 2)
})

test('the day\'s job spend is read at most once a minute, and a raised budget lets jobs run again', () => {
  const t = setup(1)
  t.o.costs = row('2026-11-06T09:00:00', '0.5')
  assert.equal(t.b.held(at('2026-11-06T10:00:00')), false)
  t.o.costs += row('2026-11-06T10:00:10', '0.6')
  assert.equal(t.b.held(at('2026-11-06T10:00:30')), false)
  assert.equal(t.b.held(at('2026-11-06T10:01:00')), true)
  t.o.cap = 5
  assert.equal(t.b.held(at('2026-11-06T10:01:10')), false)
  assert.equal(t.b.spent(at('2026-11-06T10:01:10')), 1.1)
})

const JOB = 'C0TEST1:5.5#side-job-ab12cd34'
const spent = (input: number) => ({ input, cacheWrite: 0, cacheRead: 0, output: 0, who: 'scheduled' })

function capped(cap: number) {
  const l = openLedgers(mkdtempSync(`${tmpdir()}/kage-cap-`))
  const b = jobBudget({ cap: () => cap, costs: since => l.text('costs', new Date(since).toISOString()), tell: () => {}, store: openStore(':memory:') })
  return { record: costRecorder(l), held: () => b.held(Date.now()) }
}

test('a job cannot pass its cap through a resume that reports less than its last row', () => {
  const t = capped(50)
  t.record(JOB, 30, false, spent(3000), 's1')
  t.record(JOB, 25, true, spent(2500), 's1')
  assert.equal(t.held(), true)
})

test('a job cannot pass its cap through a new session reopened before its first result', () => {
  const t = capped(31)
  t.record(JOB, 30, false, spent(3000), 's1')
  t.record(JOB, 2, true, spent(200), 's2')
  assert.equal(t.held(), true)
})
