import { test } from 'node:test'
import assert from 'node:assert/strict'
import { kageletListRows } from '../files.ts'

test('kagelet list rows include run times, costs and the last report from the ledgers', () => {
  const now = new Date(2026, 10, 28, 12).getTime()
  const when = new Date(now - 3600_000).toISOString()
  const link = 'https://example.slack.com/archives/C0TEST1/p1700000000000000'
  const key = 'C0TEST1:1700000000.000000#side-kagelet-fixture'
  const text = `---\nthread: ${link}\nschedule: 0 9 * * *\npaused: yes\ntools: WebFetch\n---\nCheck the fixture.\n`
  const ledger = { runs: `${when}\tkagelet-fixture\t${key}\n`, costs: `${when}\t${key}\t0.5\n`, reports: `${when}\tfixture\tChecked it\tReview it?\n` }
  assert.deepEqual(kageletListRows([{ name: 'fixture', text }], { text: name => ledger[name] }, now), [
    { name: 'fixture', state: 'paused', key, link, cron: '0 9 * * *', tools: ['WebFetch'], lastRun: Date.parse(when), costToday: 0.5, avg7: 0, result: { at: Date.parse(when), summary: 'Checked it', needs: 'Review it?' }, by: 'owner', why: '', model: 'sonnet', modelWhy: '' },
  ])
  assert.equal(kageletListRows([{ name: 'fixture', text }], { text: name => ledger[name] }, now, false, new Set([key]))[0]?.running, true)
  assert.equal(kageletListRows([{ name: 'fixture', text }], { text: name => ledger[name] }, now, false, new Set(['C0TEST1:9.9#side-kagelet-fixture']))[0]?.running, undefined)
})
