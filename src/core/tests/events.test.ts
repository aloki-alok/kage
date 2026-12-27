import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chainLine, chainViews, eventRow, whoOf, type KageEvent, turnOutcome } from '../events.ts'

test('an event row is one short line: no breaks, no tabs, cut at 200 characters', () => {
  const e = eventRow({ kind: 'report', who: 'deploys', trace: 't1', detail: `ok\n\tline two ${'x'.repeat(300)}` })
  assert.equal(e.detail.length, 200)
  assert.match(e.detail, /^ok line two x+$/)
  assert.equal(e.chain, '')
  assert.equal(e.transcript, '')
})

test('who an event is about: the kagelet for its lane, else the session key', () => {
  assert.equal(whoOf('C1:5.5#side-kagelet-deploys'), 'deploys')
  assert.equal(whoOf('C1:5.5'), 'C1:5.5')
  assert.equal(whoOf('dm'), 'dm')
})

test('a chain reads as its steps and where it stopped, from its handoff and run.end events', () => {
  const e = (at: number, kind: KageEvent['kind'], who: string, chain: string, detail: string): KageEvent =>
    ({ at: `2026-11-14T09:00:0${at}.000Z`, kind, who, trace: '', chain, detail, transcript: '' })
  const all = [
    e(0, 'handoff', 'a', 'c1', 'to b, link: ok'),
    e(1, 'run.end', 'b', 'c1', '$0.10, reported'),
    e(2, 'handoff', 'b', 'c1', 'to c, note: ok'),
    e(3, 'run.end', 'c', 'c1', '$0.10, reported'),
    e(1, 'handoff', 'x', 'c2', 'to y, note: ok'),
    e(2, 'handoff', 'y', 'c2', 'stopped: needs approval'),
    e(1, 'handoff', 'p', 'c3', 'to q, note: failed, over the chain cap'),
    e(1, 'handoff', 'm', 'c4', 'to n, note: ok'),
    e(1, 'tool', 'z', '', 'WebSearch'),
  ]
  assert.deepEqual(chainViews(all).map(chainLine), [
    'a > b > c  done',
    'x > y  stopped at y: needs approval',
    'p > q  stopped before q: over the chain cap',
    'm > n  running',
  ])
})

test('a turn ends in one fixed word: ok, or the class of what went wrong', () => {
  const of = (f: Partial<Parameters<typeof turnOutcome>[0]>) => turnOutcome({ failed: false, ...f })
  assert.equal(of({}), 'ok')
  assert.equal(of({ unposted: true }), 'nothing_posted')
  assert.equal(of({ stopped: true, failed: true }), 'cut')
  assert.equal(of({ failed: true, limit: 'rate_limit', apiError: 'rate_limit', status: 429 }), 'usage_limit')
  assert.equal(of({ failed: true, limit: 'overloaded', apiError: 'overloaded', status: 529 }), 'api_error')
  assert.equal(of({ failed: true, apiError: 'server_error' }), 'offline')
  assert.equal(of({ failed: true, apiError: 'server_error', status: 500 }), 'api_error')
  assert.equal(of({ failed: true, terminal: 'api_error' }), 'api_error')
  assert.equal(of({ failed: true, terminal: 'rapid_refill_breaker', apiError: 'invalid_request' }), 'compaction')
  assert.equal(of({ failed: true, compactFailed: true }), 'compaction')
  assert.equal(of({ compactFailed: true }), 'ok')
  assert.equal(of({ failed: true, refused: true }), 'refused')
  assert.equal(of({ failed: true, terminal: 'max_turns' }), 'error')
})
