import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { kageletInfo, spendNow } from '../app-details.ts'

const LINK = 'https://test.slack.com/archives/CTEST1/p1700000000123456'
const KEY = 'CTEST1:1700000000.123456#side-kagelet-dials'
const NOW = Date.parse('2026-11-28T12:30:00.000Z')

function folder(job: string) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-details-'))
  mkdirSync(join(dir, 'dials'))
  writeFileSync(join(dir, 'dials', 'job.md'), `---\nthread: ${LINK}\nschedule: 0 * * * *\ntools: WebSearch\nby: owner\nwhy: watch dials\n---\n${job}\n`)
  return dir
}

test("a kagelet's details carry its job with secrets hidden and its newest runs first, each with status, cost and report", () => {
  const ledgers = {
    runs: '2026-11-28T11:00:00.000Z\tkagelet-dials\n2026-11-28T12:00:00.000Z\tkagelet-dials\n',
    costs: `2026-11-28T11:01:00.000Z\t${KEY}\t0.25\n`,
    reports: '2026-11-28T11:02:00.000Z\tdials\tdrop seen\traise the cap?\n',
  }
  const info = kageletInfo({ dir: folder('Count dials with token sk-live-1234567890abcdef and post the drop.'), ledgers, mask: s => s.replace('sk-live-1234567890abcdef', '[secret]'), now: NOW })('dials')
  assert.ok(!('refused' in info))
  assert.equal(info.job, 'Count dials with token [secret] and post the drop.')
  assert.deepEqual(info.runs.map(r => [r.status, r.usd]), [['running', 0], ['ok', 0.25]])
  assert.match(info.runs[1]!.report, /drop seen/)
})

test('details for a kagelet that is not there are refused, and a name that is not a kagelet name never reaches the disk', () => {
  const read = kageletInfo({ dir: folder('x'), ledgers: { runs: '', costs: '', reports: '' }, mask: s => s, now: NOW })
  assert.deepEqual(read('gone'), { refused: 'no kagelet is named gone' })
  assert.deepEqual(read('../dials'), { refused: 'no kagelet is named ../dials' })
})

test("today's spend sums today's turns, with the 7-day average of the days before", () => {
  const costs = ['2026-11-27T10:00:00.000Z\tk\t4.00', '2026-11-28T09:00:00.000Z\tk\t1.50', '2026-11-28T10:00:00.000Z\tk\t0.50'].join('\n')
  const s = spendNow(costs, NOW)
  assert.equal(s.today, 2)
  assert.equal(s.turns, 2)
  assert.equal(typeof s.average, 'number')
})
