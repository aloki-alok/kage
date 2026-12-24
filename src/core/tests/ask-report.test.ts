import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { askReport, askReportText } from '../ask-report.ts'
import type { TrustLine } from '../trust.ts'

const NOW = Date.parse('2026-12-09T12:00:00.000Z')
const row = (...cells: string[]) => cells.join('\t')
const open = (when: string, thread: string, what: string, kind = '', reach = '', who = '') => row(when, 'open', thread, '', what, kind, reach, who, kind ? 'ask' : '')
const line = (o: Partial<TrustLine>): TrustLine => ({ id: 'T1', who: 'UTEAM0001', kind: 'prod-read', reach: 'orders', answer: 'yes', once: true, link: '', at: '2026-12-01T00:00:00.000Z', state: 'live', ...o })

describe('kage asks counts what reached the owner', () => {
  test('typed asks group by teammate and kind, and an ask after an earlier yes for the same reach counts as covered', () => {
    const waiting = [
      open('2026-11-30T00:00:00.000Z', 'C1:1.1', 'read orders', 'prod-read', 'orders', 'UTEAM0001'),
      open('2026-12-02T00:00:00.000Z', 'C1:2.2', 'read orders', 'prod-read', 'orders', 'UTEAM0001'),
      open('2026-12-03T00:00:00.000Z', 'C1:3.3', 'read users', 'prod-read', 'users', 'UTEAM0001'),
    ].join('\n')
    const r = askReport({ waiting, cards: '', steps: '', lines: [line({})], now: NOW })
    assert.deepEqual(r.typed, [{ who: 'UTEAM0001', kind: 'prod-read', asks: 3, threads: 3, hadYes: 1, learnable: true }])
  })

  test('a yes saved after the ask, a no, or a yes for another teammate covers nothing', () => {
    const waiting = open('2026-12-02T00:00:00.000Z', 'C1:2.2', 'read orders', 'prod-read', 'orders', 'UTEAM0001')
    const lines = [line({ at: '2026-12-05T00:00:00.000Z' }), line({ answer: 'no' }), line({ who: 'UTEAM0002' })]
    assert.equal(askReport({ waiting, cards: '', steps: '', lines, now: NOW }).typed[0]!.hadYes, 0)
  })

  test('a hard floor kind is never learnable, so it never counts as covered', () => {
    const waiting = open('2026-12-02T00:00:00.000Z', 'C1:2.2', 'deploy', 'prod-deploy', 'api', 'UTEAM0001')
    const r = askReport({ waiting, cards: '', steps: '', lines: [line({ kind: 'prod-deploy', reach: 'api' })], now: NOW })
    assert.deepEqual(r.typed, [{ who: 'UTEAM0001', kind: 'prod-deploy', asks: 1, threads: 1, hadYes: 0, learnable: false }])
  })

  test('asks older than 14 days and resolved rows are left out, and untyped asks are counted apart', () => {
    const waiting = [
      open('2026-11-20T00:00:00.000Z', 'C1:1.1', 'old', 'prod-read', 'orders', 'UTEAM0001'),
      open('2026-12-04T00:00:00.000Z', 'C2:1.1', 'pick a name for the bucket'),
      open('2026-12-05T00:00:00.000Z', 'C2:1.1', 'which region?'),
      row('2026-12-05T01:00:00.000Z', 'answered', 'C2:1.1', '', ''),
    ].join('\n')
    const r = askReport({ waiting, cards: '', steps: '', lines: [], now: NOW })
    assert.deepEqual(r.typed, [])
    assert.deepEqual(r.untyped, { asks: 2, threads: 1 })
  })

  test('cards group by kind, and a card for a call the owner allowed before counts as covered', () => {
    const cards = [
      row('2026-12-01T00:00:00.000Z', 'C1:1.1', 'Bash', 'shell', 'fpA', 'allow', ''),
      row('2026-12-02T00:00:00.000Z', 'C1:2.2', 'Bash', 'shell', 'fpA', 'allow', ''),
      row('2026-12-03T00:00:00.000Z', 'C1:3.3', 'Bash', 'shell', 'fpB', 'deny', ''),
      row('2026-12-04T00:00:00.000Z', 'C1:4.4', 'Bash', 'shell', 'fpB', 'allow', ''),
    ].join('\n')
    assert.deepEqual(askReport({ waiting: '', cards, steps: '', lines: [], now: NOW }).cards, [{ kind: 'shell', asks: 4, threads: 4, hadYes: 1 }])
  })

  test('steps run on a saved yes are counted as asks skipped', () => {
    const steps = [row('2026-12-03T00:00:00.000Z', 'C1:1.1', 'UTEAM0001', 'prod-read', 'orders', 'T1'), row('2026-11-01T00:00:00.000Z', 'C1:1.1', 'UTEAM0001', 'prod-read', 'orders', 'T1')].join('\n')
    assert.equal(askReport({ waiting: '', cards: '', steps, lines: [], now: NOW }).skipped, 1)
  })
})

describe('the report text', () => {
  test('leads with the totals and says how many a standing yes would have saved', () => {
    const waiting = [
      open('2026-11-30T00:00:00.000Z', 'C1:1.1', 'read orders', 'prod-read', 'orders', 'UTEAM0001'),
      open('2026-12-02T00:00:00.000Z', 'C1:2.2', 'read orders', 'prod-read', 'orders', 'UTEAM0001'),
    ].join('\n')
    const text = askReportText(askReport({ waiting, cards: '', steps: '', lines: [line({})], now: NOW }))
    assert.match(text.split('\n')[0]!, /^2 asks in 2 threads in the last 14 days\. 1 came after you had said yes to the same thing\.$/)
    assert.match(text, /UTEAM0001 +prod-read +2 +2 +1/)
  })

  test('says so when nothing reached the owner', () => {
    assert.equal(askReportText(askReport({ waiting: '', cards: '', steps: '', lines: [], now: NOW })), 'No asks reached you in the last 14 days.')
  })
})
