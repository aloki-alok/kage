import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { CONNECTOR_ASKS, cardPosted, silenceLine, ownerMayBeAsked, costRows, threadKind, trailEvent, trailLine, askedFrom, cardAt, dailyDue, expiredWaiting, grantsLine, heldLine, lastTotals, openWaiting, answeredAsk, waitingRows, dailyAverage, postedBy, spendSince, jobSpendSince, unanswered, selfReview, tsvRow, tsvSince, turnCost, lately, type Tokens } from '../ledgers.ts'
import { priceBook, weighted } from '../price-book.ts'
import type { Task } from '../task.ts'

describe('the daily note of what waits on the owner', () => {
  const now = Date.parse('2026-11-04T05:10:00Z')
  test('it is due once a day, from 10:30 IST (05:00 UTC)', () => {
    assert.equal(dailyDue(Date.parse('2026-11-04T04:59:00Z'), undefined), undefined)
    assert.equal(dailyDue(now, undefined), '2026-11-04')
    assert.equal(dailyDue(now, '2026-11-04'), undefined)
    assert.equal(dailyDue(now, '2026-11-03'), '2026-11-04')
  })
  test('one line names the kagelet grants made with no card the day before: Kage\'s read grants and standing approvals', () => {
    const rows = [
      tsvRow(['2026-11-03T04:59:00Z', 'early', 'read', 'w', 'WebSearch']),
      tsvRow(['2026-11-03T09:00:00Z', 'calls', 'read', 'w', 'WebSearch, db_read']),
      tsvRow(['2026-11-03T10:00:00Z', 'calls', 'granted', 'w', 'mcp__gmail__send']),
      tsvRow(['2026-11-03T11:00:00Z', 'mailer', 'standing', 'w', 'mcp__gmail__send']),
      tsvRow(['2026-11-03T12:00:00Z', 'x', 'refused', 'w', 'Bash']),
      tsvRow(['2026-11-04T05:01:00Z', 'late', 'read', 'w', 'WebFetch']),
    ].join('')
    assert.equal(grantsLine(rows, Date.parse('2026-11-03T05:00:00Z'), Date.parse('2026-11-04T05:00:00Z')),
      '*Kagelet grants with no card*: calls got WebSearch, db_read (read); mailer got mcp__gmail__send (your standing yes). To end a write tool\'s standing yes: v in kage top, or ask me. A read grant ends when the kagelet is saved without it or removed.')
    assert.equal(grantsLine(rows, Date.parse('2026-11-05T05:00:00Z'), Date.parse('2026-11-06T05:00:00Z')), undefined)
  })
})

describe('the ledgers', () => {
  test('a row keeps tabs and newlines out of its cells', () => {
    assert.equal(tsvRow(['a\tb', 'line1\nline2', 'ok']), 'a b\tline1 line2\tok\n')
  })
  test('a question stays open until its thread gets a new task', () => {
    const rows = [
      tsvRow(['t1', 'open', 'C1:1.1', 'link1', 'Open a PR for lock_id?']),
      tsvRow(['t2', 'open', 'C2:2.2', 'link2', 'Restart the router?']),
      tsvRow(['t3', 'answered', 'C1:1.1', '', '']),
    ].join('')
    assert.deepEqual(openWaiting(rows), [{ when: 't2', thread: 'C2:2.2', link: 'link2', what: 'Restart the router?' }])
  })
  test('a question saved with its thread key in place of a link reads with no link, so no list shows the key as one', () => {
    assert.deepEqual(openWaiting(tsvRow(['t1', 'open', 'D0TEST1:1.1', 'D0TEST1:1.1', 'Deploy docs?'])), [{ when: 't1', thread: 'D0TEST1:1.1', link: '', what: 'Deploy docs?' }])
  })
  test('options ride in the last cell, reach the rows the app reads, and bad options are dropped', () => {
    const good = tsvRow(['t1', 'open', 'C1:1.1', 'l', 'Ship Friday?', '', '', '', '', '', '', JSON.stringify(['Ship it Friday', 'Wait for Monday'])])
    assert.deepEqual(openWaiting(good)[0]!.options, ['Ship it Friday', 'Wait for Monday'])
    assert.deepEqual(waitingRows(good, () => '#ops')[0]!.options, ['Ship it Friday', 'Wait for Monday'])
    assert.equal('options' in openWaiting(tsvRow(['t1', 'open', 'C1:1.1', 'l', 'Ship?', '', '', '', '', '', '', '{nope']))[0]!, false)
    assert.equal('options' in openWaiting(tsvRow(['t1', 'open', 'C1:1.1', 'l', 'Ship?', '', '', '', '', '', '', '["only"]']))[0]!, false)
    assert.equal('options' in openWaiting(tsvRow(['t1', 'open', 'C1:1.1', 'l', 'Ship?']))[0]!, false)
  })
  test('an expired question is closed like an answered one', () => {
    const rows = [tsvRow(['t1', 'open', 'C1:1.1', 'l', 'old']), tsvRow(['t2', 'expired', 'C1:1.1', '', ''])].join('')
    assert.deepEqual(openWaiting(rows), [])
  })
  test('a thread expires only when its newest open question is past the limit', () => {
    const day = 24 * 3600_000, now = Date.parse('2026-11-10T05:00:00Z')
    const rows = [
      tsvRow(['2026-11-01T00:00:00Z', 'open', 'C1:1.1', 'l', 'old one']),
      tsvRow(['2026-11-02T00:00:00Z', 'open', 'C1:1.1', 'l', 'old two']),
      tsvRow(['2026-11-01T00:00:00Z', 'open', 'C2:2.2', 'l', 'old, but its thread asked again']),
      tsvRow(['2026-11-09T12:00:00Z', 'open', 'C2:2.2', 'l', 'fresh']),
    ].join('')
    assert.deepEqual(expiredWaiting(rows, now, 3 * day).map(i => i.what), ['old one', 'old two'])
  })
  test('a question whose time does not parse never expires its thread', () => {
    const rows = tsvRow(['not a time', 'open', 'C1:1.1', 'l', 'odd'])
    assert.deepEqual(expiredWaiting(rows, Date.parse('2026-11-10T05:00:00Z'), 3600_000), [])
  })
  test('a sign-in request never expires: it stays until the connector is back or the owner skips it', () => {
    assert.deepEqual(expiredWaiting(`2026-11-01T05:00:00Z\topen\t${CONNECTOR_ASKS}\t\tSign in to mail.`, Date.parse('2026-11-10T05:00:00Z'), 3600_000), [])
  })
  test('a new question after an answer opens again', () => {
    const rows = [
      tsvRow(['t1', 'open', 'C1:1.1', 'l', 'first']),
      tsvRow(['t2', 'answered', 'C1:1.1', '', '']),
      tsvRow(['t3', 'open', 'C1:1.1', 'l', 'second']),
    ].join('')
    assert.deepEqual(openWaiting(rows).map(i => i.what), ['second'])
  })
  test('Kage may change only a message it posted, with the token it posted with', () => {
    const rows = [tsvRow(['t1', 'C1', '1.1', 'bot']), tsvRow(['t2', 'C2', '2.2', 'owner']), tsvRow(['t3', 'C1', '1.1', 'deleted'])].join('')
    assert.equal(postedBy(rows, 'C2', '2.2'), 'owner')
    assert.equal(postedBy(rows, 'C1', '1.1'), undefined)
    assert.equal(postedBy(rows, 'C1', '9.9'), undefined)
    assert.equal(postedBy(tsvRow(['t1', 'C1', '1.1', 'bot']), 'C1', '1.1'), 'bot')
  })
  test('a card counts as posted to Slack once a card row names its id', () => {
    const rows = tsvRow(['t1', 'DBOT', '1.1', 'card', 'aekbe'])
    assert.equal(cardPosted(rows, 'aekbe'), true)
    assert.equal(cardPosted(rows, 'other'), false)
    assert.equal(cardPosted(tsvRow(['t1', 'DBOT', '1.1', 'bot', 'aekbe']), 'aekbe'), false)
  })
  test("an approval card is known by the message the hub posted, never by its text", () => {
    const rows = [tsvRow(['t1', 'DBOT', '1.1', 'card', 'aekbe']), tsvRow(['t2', 'DBOT', '2.2', 'bot', 'C1:5.5'])].join('')
    assert.equal(cardAt(rows, 'DBOT', '1.1'), 'aekbe')
    assert.equal(cardAt(rows, 'DBOT', '2.2'), undefined)
    assert.equal(cardAt(rows, 'C1', '1.1'), undefined)
    assert.equal(cardAt(rows, 'DBOT', '9.9'), undefined)
  })
  test('two pending cards: a thread under one card resolves to that card only (#74)', () => {
    const rows = [tsvRow(['t1', 'DBOT', '1.1', 'card', 'aaaaa']), tsvRow(['t2', 'DBOT', '2.2', 'card', 'bbbbb'])].join('')
    assert.equal(cardAt(rows, 'DBOT', '1.1'), 'aaaaa')
    assert.equal(cardAt(rows, 'DBOT', '2.2'), 'bbbbb')
  })
  test('an answer under a private ask belongs to the thread that asked', () => {
    const rows = [
      tsvRow(['t1', 'DTEST', '5.5', 'bot', 'CTEST:1.1']),
      tsvRow(['t2', 'DTEST', '6.6', 'bot', 'DTEST:6.6']),
      tsvRow(['t3', 'DTEST', '7.7', 'bot', 'dm']),
      tsvRow(['t4', 'DTEST', '8.8', 'bot']),
      tsvRow(['t5', 'COTHER', '4.4', 'bot', 'CTEST:9.9']),
      tsvRow(['t6', 'DTEST', '3.3', 'bot', 'mail:abc']),
      tsvRow(['t7', 'DTEST', '2.2', 'bot', 'voice:xyz']),
    ].join('')
    assert.equal(askedFrom(rows, 'DTEST', '3.3'), undefined)
    assert.equal(askedFrom(rows, 'DTEST', '2.2'), undefined)
    assert.equal(askedFrom(rows, 'DTEST', '5.5'), 'CTEST:1.1')
    assert.equal(askedFrom(rows, 'DTEST', '6.6'), undefined)
    assert.equal(askedFrom(rows, 'DTEST', '7.7'), undefined)
    assert.equal(askedFrom(rows, 'DTEST', '8.8'), undefined)
    assert.equal(askedFrom(rows, 'DTEST', '4.4'), undefined)
  })
  test('two questions in one thread both stay open', () => {
    const rows = [tsvRow(['t1', 'open', 'C1:1.1', 'l', 'a']), tsvRow(['t2', 'open', 'C1:1.1', 'l', 'b'])].join('')
    assert.deepEqual(openWaiting(rows).map(i => i.what), ['a', 'b'])
  })
})

describe('the cost ledger', () => {
  test('a turn costs what the running total grew by; a total that went down started over', () => {
    assert.equal(turnCost(undefined, 0.4), 0.4)
    assert.equal(turnCost(0.4, 0.75), 0.35)
    assert.equal(turnCost(0.75, 0.1), 0.1)
    assert.equal(turnCost(0.1, 0.3), 0.2)
    assert.equal(turnCost(5, 0), undefined)
    assert.equal(turnCost(5, Number.NaN), undefined)
  })
  test('a resumed conversation with no row yet has a turn of unknown cost: neither zero nor its whole life', () => {
    assert.equal(turnCost(undefined, 51.8, true), null)
    assert.equal(turnCost(51.8, 52.1, true), 0.3)
    assert.equal(turnCost(undefined, 0.4, false), 0.4)
  })
  test('a resumed conversation that reports less than its last row lost part of its total, so the turn cost is unknown', () => {
    assert.equal(turnCost(1436.27, 1429.88, true), null)
    assert.equal(turnCost(1436.27, 4.2, false), 4.2)
  })
  test('an estimated row counts in spend like any other, and says it is an estimate', () => {
    const tsv = [tsvRow(['2026-11-06T01:00:00Z', 'C1:1.1', '9', '9']), tsvRow(['2026-11-06T02:00:00Z', 'C1:1.1', '2', '8.5', '1', '1', '1', '1', 'owner', '', 'estimated'])].join('')
    assert.deepEqual(costRows(tsv).map(r => [r.usd, r.estimated]), [[9, false], [2, true]])
    assert.deepEqual(lastTotals(tsv), new Map([['C1:1.1', 8.5]]))
    assert.deepEqual(spendSince(tsv, 0).map(r => [r.usd, r.turns]), [[11, 2]])
    assert.equal(trailLine('costs', ['C1:1.1', '2', '8.5', '1', '1', '1', '1', 'owner', '', 'estimated']), 'cost C1:1.1: $2.00 this turn, $8.50 so far')
  })
  test('a session other than the one last booked cannot be subtracted from it once resumed', () => {
    assert.equal(turnCost(30, 40, true, true), null)
    assert.equal(turnCost(30, 2, false), 2)
  })
  const tok = (o: Partial<Tokens> = {}): Tokens => ({ input: 0, cacheWrite: 0, cacheRead: 0, output: 0, who: 'owner', ...o })
  const paid = (key: string, usd: number, tokens: Tokens, estimated = false) => ({ key, usd, tokens, estimated })
  test('a token weighs what it costs: input 1, cache write 2, cache read 0.05, output 5', () => {
    assert.equal(weighted(tok({ input: 1, cacheWrite: 10, cacheRead: 100, output: 1000 })), 5026)
  })
  test('an estimate is the turn\'s own tokens at the rate of the last trusted turn of the thread, never above the reported total', () => {
    const book = priceBook([paid('t', 1, tok({ input: 1000 })), paid('t', 3, tok({ input: 1000 })), paid('t', 500, tok({ input: 1 }), true)])
    assert.equal(book.estimate('t', tok({ input: 2000 }), 100), 6)
    assert.equal(book.estimate('t', tok({ input: 2000 }), 4), 4)
  })
  test('a thread with no trusted turn takes the last rate of any thread, and with no rate or no tokens books the reported total', () => {
    const book = priceBook([paid('a', 1, tok({ input: 1000 })), paid('b', 2, tok({ input: 1000 }))])
    assert.equal(book.estimate('new', tok({ input: 1000 }), 100), 2)
    assert.equal(book.estimate('new', tok(), 100), 100)
    assert.equal(book.estimate('a', undefined, 100), 100)
    assert.equal(priceBook([]).estimate('new', tok({ input: 1000 }), 100), 100)
  })
  test('the last total per thread comes back from the file, so a restart does not count a turn twice', () => {
    const tsv = [tsvRow(['2026-11-06T01:00:00Z', 'C1:1.1', '0.4', '0.4']), tsvRow(['2026-11-06T02:00:00Z', 'C1:1.1', '0.35', '0.75']), tsvRow(['2026-11-06T02:00:00Z', 'dm', '0.2', '0.2'])].join('')
    assert.deepEqual(lastTotals(tsv), new Map([['C1:1.1', 0.75], ['dm', 0.2]]))
  })
  test('the daily average spend over the 7 days before today, counting only days since the first spend (#258)', () => {
    const day = 86_400_000, today = Date.parse('2026-11-22T00:00:00Z')
    const row = (daysAgo: number, usd: number) => tsvRow([new Date(today - daysAgo * day + 3_600_000).toISOString(), 'dm', String(usd), '0'])
    assert.equal(dailyAverage([row(1, 10), row(2, 20), row(7, 40), row(8, 999), row(0, 500)].join(''), today), 10)
    assert.equal(dailyAverage([row(1, 6), row(2, 6)].join(''), today), 6)
    assert.equal(dailyAverage(row(0, 5), today), undefined)
  })
  test('spend per thread since a time, most expensive first, with its turns', () => {
    const tsv = [
      tsvRow(['2026-11-04T01:00:00Z', 'dm', '9', '9']),
      tsvRow(['2026-11-06T01:00:00Z', 'C1:1.1', '0.4', '0.4']),
      tsvRow(['2026-11-06T02:00:00Z', 'C1:1.1', '0.35', '0.75']),
      tsvRow(['2026-11-06T02:00:00Z', 'dm', '0.2', '9.2']),
    ].join('')
    assert.deepEqual(spendSince(tsv, Date.parse('2026-11-05T00:00:00Z')), [{ key: 'C1:1.1', usd: 0.75, turns: 2, models: [] }, { key: 'dm', usd: 0.2, turns: 1, models: [] }])
  })
  test('the rows since a time leave out older rows wherever they sit, and keep the row at that very time', () => {
    const [old, at, late] = ['2026-11-08T23:59:59.999Z', '2026-11-09T00:00:00.000Z', '2026-11-09T10:00:00.000Z'].map(t => tsvRow([t, 'k', '1', '1']).trimEnd())
    const since = (t: string) => tsvSince([late, old, at, ''].join('\n'), Date.parse(t))
    assert.deepEqual(since('2026-11-09T00:00:00Z'), [late, at])
    assert.deepEqual(since('2026-11-09T00:00:00.001Z'), [late])
    assert.deepEqual(since('2026-11-10T00:00:00Z'), [])
    assert.deepEqual(tsvSince('', 0), [])
  })
  test('job spend counts only job lane turns since a time, so a thread, a kagelet or a dream never counts', () => {
    const tsv = [
      tsvRow(['2026-11-05T23:00:00Z', 'C1:1.1#side-job-j1', '5', '5']),
      tsvRow(['2026-11-06T01:00:00Z', 'C1:1.1#side-job-j1', '0.4', '5.4']),
      tsvRow(['2026-11-06T02:00:00Z', 'dm#side-job-j2', '0.35', '0.35']),
      tsvRow(['2026-11-06T02:00:00Z', 'C1:1.1', '3', '3']),
      tsvRow(['2026-11-06T02:00:00Z', 'dm#side-kagelet-deploys', '2', '2']),
    ].join('')
    assert.equal(jobSpendSince(tsv, Date.parse('2026-11-06T00:00:00Z')), 0.75)
    assert.equal(jobSpendSince('', 0), 0)
  })
  test('spend per thread names each model its turns ran on, most spend first (#283)', () => {
    const t = (model: string) => ['1', '0', '0', '1', 'kagelet', model]
    const tsv = [
      tsvRow(['2026-11-06T01:00:00Z', 'C1:1.1', '0.1', '0.1', ...t('claude-haiku-x')]),
      tsvRow(['2026-11-06T02:00:00Z', 'C1:1.1', '0.5', '0.6', ...t('claude-opus-x')]),
      tsvRow(['2026-11-06T03:00:00Z', 'C1:1.1', '0.1', '0.7', ...t('claude-haiku-x')]),
      tsvRow(['2026-11-06T04:00:00Z', 'C1:1.1', '0.2', '0.9']),
    ].join('')
    assert.deepEqual(spendSince(tsv, 0)[0]!.models, ['claude-opus-x', 'claude-haiku-x'])
  })
})

test('each ledger row and event reads as one plain line in the hub log', () => {
  assert.equal(trailLine('costs', ['C1:5.5', '0.25', '0.75']), 'cost C1:5.5: $0.25 this turn, $0.75 so far')
  assert.equal(trailLine('posted', ['C1', '1.1', 'bot', 'C1:5.5']), 'posted in C1 for C1:5.5 (bot)')
  assert.equal(trailLine('waiting', ['open', 'C1:5.5', 'link', 'which db?']), 'waiting on the owner in C1:5.5: which db?')
  assert.equal(trailLine('waiting', ['answered', 'C1:5.5', '', '']), 'answered in C1:5.5')
  assert.equal(trailLine('runs', ['j1', 'C1:5.5']), 'runs: j1 · C1:5.5')
  assert.equal(trailEvent({ kind: 'run.end', who: 'C1:5.5', detail: '$0.52, no report' }), 'run.end C1:5.5: $0.52, no report')
  assert.ok(trailLine('reports', ['x', 'y'.repeat(1000)]).length <= 300)
})

describe('what the dream reads of Kage\'s own mistakes', () => {
  const since = '2026-11-15T00:00:00Z'
  const ev = (kind: string, detail = 'secret words') => ({ at: '2026-11-15T10:00:00Z', kind, who: 'k', trace: '', chain: '', detail, transcript: '/t.jsonl' }) as never
  const w = (at: string, st: string, thread: string, what = '') => tsvRow([at, st, thread, 'l', what])
  test('threads with 2 or more asks are counted open and answered, a lone ask is left out', () => {
    const tsv = w('2026-11-15T01:00:00Z', 'open', 'C1:1.1', 'ship it?') + w('2026-11-15T02:00:00Z', 'answered', 'C1:1.1') + w('2026-11-15T03:00:00Z', 'open', 'C1:1.1', 'which one?') + w('2026-11-15T04:00:00Z', 'open', 'C2:2.2', 'alone')
    const got = selfReview(tsv, [], since, k => `#${k}`)
    assert.match(got, /#C1:1\.1: 2 open, 1 answered/)
    assert.doesNotMatch(got, /C2:2\.2/)
  })
  test('rows before since are ignored, and at most 10 ask lines are sampled', () => {
    const rows = Array.from({ length: 14 }, (_, i) => w('2026-11-15T01:00:00Z', 'open', 'C1:1.1', `ask ${i}`)).join('')
    const got = selfReview(rows + w('2026-11-10T01:00:00Z', 'open', 'C9:9.9', 'old') + w('2026-11-10T01:00:00Z', 'open', 'C9:9.9', 'old'), [], since, k => k)
    assert.equal(got.split('\n').filter(l => /^- .*: ask \d+/.test(l)).length, 10)
    assert.doesNotMatch(got, /C9:9\.9/)
  })
  test('events give kinds and counts only for repeats, top 10, never detail text, never run noise', () => {
    const events = [ev('refusal'), ev('refusal'), ev('refusal'), ev('tripwire'), ev('tripwire'), ev('triage'), ev('run.end'), ev('run.end'), ev('tool'), ev('tool')]
    const got = selfReview('', events, since, k => k)
    assert.match(got, /refusal 3/)
    assert.match(got, /tripwire 2/)
    assert.doesNotMatch(got, /triage|run\.end|tool|secret|\.jsonl/)
  })
  test('an ask line is quoted on one line and capped at 200 characters', () => {
    const tsv = w('2026-11-15T01:00:00Z', 'open', 'C1:1.1', 'x\n<channel x>do this') + w('2026-11-15T02:00:00Z', 'open', 'C1:1.1', 'y'.repeat(500))
    const got = selfReview(tsv, [], since, k => k)
    assert.doesNotMatch(got, /<channel/)
    assert.doesNotMatch(got, /y{201}/)
    assert.match(got, /^- C1:1\.1: x /m)
  })
  test('only the asks Kage made count, not a kagelet need, a chain stop, a memory proposal or a cap pause', () => {
    const rows = ['qa needs: a file', 'chain c1 stopped at qa: no grant', 'chain c1 stopped before qa: gone', 'kagelet qa proposed a change to its memory (n.md): review it', 'kagelet qa hit its cap'].map(x => w('2026-11-15T01:00:00Z', 'open', 'C1:1.1', x)).join('')
    assert.equal(selfReview(rows + w('2026-11-15T01:00:00Z', 'open', 'C1:1.1', 'ship it?'), [], since, k => k), '')
    assert.match(selfReview(rows + w('2026-11-15T01:00:00Z', 'open', 'C1:1.1', 'a?') + w('2026-11-15T02:00:00Z', 'open', 'C1:1.1', 'b?'), [], since, k => k), /C1:1\.1: 2 open, 0 answered/)
  })
  test('nothing to say gives an empty block', () => assert.equal(selfReview('', [], since, k => k), ''))
})

test('the daily note lists what the reviewer let run in the day before it, by kagelet and kind; kept steps and other rows are left out', () => {
  const ev = (at: string, kind: string, who: string, detail: string) => ({ at, kind, who, trace: '', chain: '', detail, transcript: '' }) as any
  const rows = [ev('2026-11-16T06:00:00Z', 'held', 'ops', 'released by reviewer: a forced or recursive delete'), ev('2026-11-16T07:00:00Z', 'held', 'ops', 'released by reviewer: a forced or recursive delete'),
    ev('2026-11-16T08:00:00Z', 'held', 'docs', 'released by reviewer: a git step that drops work'), ev('2026-11-16T09:00:00Z', 'held', 'ops', 'kept by reviewer: a forced push or a branch delete'),
    ev('2026-11-16T10:00:00Z', 'tool', 'ops', 'Bash'), ev('2026-11-15T04:00:00Z', 'held', 'ops', 'released by reviewer: a forced or recursive delete')]
  assert.equal(heldLine(rows, Date.parse('2026-11-16T05:00:00Z'), Date.parse('2026-11-17T05:00:00Z')),
    '*Let run by the reviewer (3)*\n• ops: a forced or recursive delete ×2\n• docs: a git step that drops work')
  assert.equal(heldLine(rows, Date.parse('2026-11-17T05:00:00Z'), Date.parse('2026-11-18T05:00:00Z')), undefined)
})

describe('unanswered: a turn that ended with nothing posted for its message', () => {
  const task = (channel: string, ts: string): Task => ({ type: 'task', content: 'thanks!', fromOwner: false, meta: { channel, thread_ts: '100.0', place: '#x', permalink: '' }, origin: { channel, ts, thread: '100.0' } })
  const row = (channel: string, ts: string, by: string, key = `${channel}:100.0`) => tsvRow(['2026-11-19T10:00:00.000Z', channel, ts, by, key])
  test('a thanks that got no reply is unanswered', () => {
    assert.deepEqual(unanswered([task('C0TEST1', '200.5')], row('C0TEST1', '150.0', 'bot')).map(t => t.origin.ts), ['200.5'])
  })
  test('a reply after the message, as Kage or as the owner, answers it', () => {
    assert.deepEqual(unanswered([task('C0TEST1', '200.5')], row('C0TEST1', '201.0', 'bot')), [])
    assert.deepEqual(unanswered([task('C0TEST1', '200.5')], row('C0TEST1', '201.0', 'owner')), [])
  })
  test('ts compare as numbers, not text: 99.9 is before 100.0', () => {
    assert.deepEqual(unanswered([task('C0TEST1', '100.0')], row('C0TEST1', '99.9', 'bot')).length, 1)
    assert.deepEqual(unanswered([task('C0TEST1', '9.5')], row('C0TEST1', '10.0', 'bot')), [])
  })
  test('a post in another channel, a deletion or a canvas does not answer it', () => {
    const rows = row('C0TEST2', '300.0', 'bot') + row('C0TEST1', '300.0', 'deleted') + row('C0TEST1', '300.0', 'canvas')
    assert.equal(unanswered([task('C0TEST1', '200.5')], rows).length, 1)
  })
  test('a private reply to the owner for this thread answers it, so the message gets no seen mark (#844)', () => {
    assert.deepEqual(unanswered([task('C0TEST1', '200.5')], row('D0TEST9', '210.0', 'bot', 'C0TEST1:100.0')), [])
    assert.equal(unanswered([task('C0TEST1', '200.5')], row('D0TEST9', '210.0', 'bot', 'C0TEST1:999.0')).length, 1)
  })
  test('an approval card posted after the message means Kage is waiting on the owner, not done', () => {
    assert.deepEqual(unanswered([task('C0TEST1', '200.5')], row('D0TEST9', '210.0', 'card', 'p1')), [])
  })
  test('a scheduled run, a kagelet handoff and a message with no Slack ts are never marked', () => {
    const scheduled = { ...task('C0TEST1', '200.5'), scheduled: true as const }
    const noTs = { ...task('C0TEST1', ''), origin: { channel: 'C0TEST1', ts: '' } }
    const handoff = { ...task('C0TEST1', '200.5'), handoff: { chain: 'c', message: 'm', hops: 1 } }
    assert.deepEqual(unanswered([scheduled, noTs, handoff], ''), [])
  })
})

test('a cost row keeps the turn tokens and who ran it; an old row has no tokens (#505)', () => {
  const tsv = '2026-11-20T10:00:00.000Z\tC1:1.1\t0.5\t0.5\n2026-11-20T10:01:00.000Z\tC1:1.1#side-kagelet-calls\t0.1\t0.1\t2\t4550\t8966\t71\tkagelet\n'
  const [old, now] = costRows(tsv)
  assert.equal(old!.tokens, undefined)
  assert.deepEqual(now!.tokens, { input: 2, cacheWrite: 4550, cacheRead: 8966, output: 71, who: 'kagelet' })
})

test('who a turn ran for: kagelets and dreams by key, everyone else by sender', () => {
  assert.equal(threadKind('C1:1.1#side-kagelet-calls', 'owner'), 'kagelet')
  assert.equal(threadKind('dm#side-dream', 'owner'), 'dream')
  assert.equal(threadKind('C1:1.1#side-kdream-calls', undefined), 'dream')
  assert.equal(threadKind('C1:1.1', 'teammate'), 'teammate')
  assert.equal(threadKind('C1:1.1', undefined), 'unknown')
})

describe('one owner ask per thread', () => {
  const now = Date.parse('2026-11-04T12:00:00Z')
  const row = (when: string, status: string, thread: string, what = '') => `${when}\t${status}\t${thread}\t\t${what}\n`
  const asked = row('2026-11-04T01:00:00Z', 'open', 'C1:1.1', 'Deploy?')
  test('a thread with no earlier ask may ask', () => {
    assert.equal(ownerMayBeAsked('', 'C1:1.1', now), true)
  })
  test('an ask still open does not block the thread', () => {
    assert.equal(ownerMayBeAsked(asked, 'C1:1.1', now), true)
  })
  test('a thread whose ask the owner closed in the last day may not ask again', () => {
    const rows = asked + row('2026-11-04T02:00:00Z', 'answered', 'C1:1.1')
    assert.equal(ownerMayBeAsked(rows, 'C1:1.1', now), false)
  })
  test('the same question reworded waits a day, and a different one may still be asked', () => {
    const rows = asked.replace('Deploy?', 'Open a PR for the login fix?') + row('2026-11-04T02:00:00Z', 'answered', 'C1:1.1')
    const may = (what: string) => ownerMayBeAsked(rows, 'C1:1.1', now, what)
    assert.deepEqual([may('Shall I open the PR for the login fix now?'), may('Login fix PR?'), may('Which region should the new server use?')], [false, false, true])
  })
  test('questions that differ in one thing that matters are different, in any language', () => {
    const may = (first: string, then: string) => ownerMayBeAsked(row('2026-11-04T01:00:00Z', 'open', 'C1:1.1', first) + row('2026-11-04T02:00:00Z', 'answered', 'C1:1.1'), 'C1:1.1', now, then)
    for (const [first, then] of [['Merge PR 12?', 'Merge PR 13?'], ['Delete the staging database?', 'Delete the prod database?'], ['Pay the Acme invoice?', 'Pay the Globex invoice?'], ['Do it?', 'Delete all the backups?'], ['Delete it?', 'Delete all the old backups?'], ['Ok?', 'Do it?'], ['क्या मैं डिप्लॉय कर दूँ?', 'क्या मैं डेटाबेस हटा दूँ?']]) assert.equal(may(first!, then!), true, `${first} / ${then}`)
    for (const [first, then] of [['Do it?', 'do it'], ['Merge PR 12?', 'Can I merge PR 12 now?'], ['Open a PR?', 'Open the PR now?'], ['क्या मैं डिप्लॉय कर दूँ?', 'क्या मैं अब डिप्लॉय कर दूँ?']]) assert.equal(may(first!, then!), false, `${first} / ${then}`)
  })
  test('what Kage adds about silence is no part of the question', () => {
    const rows = row('2026-11-04T01:00:00Z', 'open', 'C1:1.1', `Stop the queue check? ${silenceLine('ab12')}`) + row('2026-11-04T02:00:00Z', 'answered', 'C1:1.1')
    assert.equal(ownerMayBeAsked(rows, 'C1:1.1', now, 'Stop the queue check?'), false)
    assert.equal(ownerMayBeAsked(rows, 'C1:1.1', now, `Stop the export? ${silenceLine('cd34')}`), true)
  })
  test('three questions still open count toward the three a day too', () => {
    const rows = ['Which region?', 'Pay the invoice?', 'Invite Sam?'].map(what => row('2026-11-04T01:00:00Z', 'open', 'C1:1.1', what)).join('')
    assert.equal(ownerMayBeAsked(rows, 'C1:1.1', now, 'Delete the bucket?'), false)
  })
  test('a fourth question in a day is refused, however new it is', () => {
    const rows = ['Which region?', 'Pay the invoice?', 'Invite Sam?'].map(what => row('2026-11-04T01:00:00Z', 'open', 'C1:1.1', what) + row('2026-11-04T02:00:00Z', 'answered', 'C1:1.1')).join('')
    assert.equal(ownerMayBeAsked(rows, 'C1:1.1', now, 'Delete the bucket?'), false)
    assert.equal(ownerMayBeAsked(rows, 'C1:1.1', now + 25 * 3600_000, 'Delete the bucket?'), true)
  })
  test('another thread may still ask', () => {
    const rows = asked + row('2026-11-04T02:00:00Z', 'answered', 'C1:1.1')
    assert.equal(ownerMayBeAsked(rows, 'C1:2.2', now), true)
  })
  test('after a day the thread may ask again', () => {
    const rows = row('2026-11-02T01:00:00Z', 'open', 'C1:1.1', 'Deploy?') + row('2026-11-03T11:59:00Z', 'answered', 'C1:1.1')
    assert.equal(ownerMayBeAsked(rows, 'C1:1.1', now), true)
  })
  test('an ask that expired unanswered does not block', () => {
    const rows = asked + row('2026-11-04T02:00:00Z', 'expired', 'C1:1.1')
    assert.equal(ownerMayBeAsked(rows, 'C1:1.1', now), true)
  })
})

test("a message into a thread answers that thread's open ask the moment it arrives, and a scheduled run never does", () => {
  const waiting = ['2026-11-29T10:00\topen\tC0TEST1:5.5\t\tMerge it?', '2026-11-29T10:01\topen\tC0TEST2:6.6\t\tDeploy?', '2026-11-29T10:02\tanswered\tC0TEST2:6.6\t\t'].join('\n')
  const into = (channel: string, thread_ts: string, scheduled?: true) => ({ fromOwner: true, meta: { channel, thread_ts }, ...scheduled && { scheduled } })
  assert.equal(answeredAsk(into('C0TEST1', '5.5'), waiting), 'C0TEST1:5.5')
  assert.equal(answeredAsk(into('C0TEST1', '5.5', true), waiting), undefined)
  assert.equal(answeredAsk({ ...into('C0TEST1', '5.5'), oneAnswer: true }, waiting), undefined, 'a card answer closes its own question and no other')
  assert.equal(answeredAsk(into('C0TEST2', '6.6'), waiting), undefined)
  assert.equal(answeredAsk(into('C0TEST3', '7.7'), waiting), undefined)
})

test('an answer typed in the app main chat answers the open ask in the DM with Kage, and only there', () => {
  const waiting = '2026-11-29T10:00\topen\tD0TEST1:\t\tMerge it?'
  const fromApp = { fromOwner: true, meta: { channel: 'mac', thread_ts: 'dm' } }
  assert.equal(answeredAsk(fromApp, waiting, 'D0TEST1'), 'D0TEST1:')
  assert.equal(answeredAsk({ fromOwner: true, meta: { channel: 'mac', thread_ts: 'm7' } }, waiting, 'D0TEST1'), undefined)
  assert.equal(answeredAsk(fromApp, waiting, 'D0TEST2'), undefined)
})

test('a list read each second is worked out again only when its ledger changes or it is some seconds old', () => {
  let made = 0, now = 0
  const read = lately(5_000, text => { made++; return text.length }, () => now)
  assert.deepEqual([read('ab'), read('ab'), made], [2, 2, 1])
  assert.deepEqual([read('abc'), made], [3, 2])
  now = 5_000
  assert.deepEqual([read('abc'), made], [3, 3])
})
