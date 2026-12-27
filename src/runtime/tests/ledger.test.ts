import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { costRecorder, openLedgers, runEvents } from '../ledger.ts'
import { costRows } from '../../core/ledgers.ts'

const dir = () => mkdtempSync(`${tmpdir()}/kage-ledger-`)

describe('the ledgers live in kage.db, and read back as the TSV text the parsers already know', () => {
  test('the hub hears every row and event as a log line', () => {
    const lines: string[] = []
    const l = openLedgers(dir(), undefined, s => lines.push(s))
    l.add('costs', ['C1:5.5', '0.25', '0.75'])
    l.event({ kind: 'run.start', who: 'C1:5.5', trace: 't', detail: 'task' })
    assert.deepEqual(lines, ['cost C1:5.5: $0.25 this turn, $0.75 so far', 'run.start C1:5.5: task'])
  })
  test('a row added is read back as one TSV line, stamped with its time, in order, per ledger', () => {
    const d = dir()
    const l = openLedgers(d, () => '2026-11-09T00:00:00.000Z')
    l.add('waiting', ['open', 'C1:5.5', 'link', 'a\tquestion\nwith breaks'])
    l.add('posted', ['C1', '6.6', 'bot', 'C1:5.5'])
    l.add('waiting', ['answered', 'C1:5.5', '', ''])
    assert.equal(l.text('waiting'), '2026-11-09T00:00:00.000Z\topen\tC1:5.5\tlink\ta question with breaks\n2026-11-09T00:00:00.000Z\tanswered\tC1:5.5\t\t\n')
    assert.equal(l.text('posted'), '2026-11-09T00:00:00.000Z\tC1\t6.6\tbot\tC1:5.5\n')
  })
  test('two openers (the hub and a tmux pane) share the same ledgers', () => {
    const d = dir()
    const hub = openLedgers(d), pane = openLedgers(d)
    hub.add('posted', ['C1', '1.1', 'bot', 'k'])
    pane.add('posted', ['C1', '2.2', 'bot', 'k'])
    assert.equal(hub.text('posted').split('\n').filter(Boolean).length, 2)
  })
  test('a ledger read before is read again with every row since, from any writer and in order', () => {
    const d = dir()
    const hub = openLedgers(d, () => '2026-11-09T00:00:00.000Z'), pane = openLedgers(d, () => '2026-11-09T00:00:01.000Z')
    hub.add('runs', ['a', 'k'])
    assert.equal(hub.text('runs'), '2026-11-09T00:00:00.000Z\ta\tk\n')
    pane.add('runs', ['b', 'k'])
    pane.add('posted', ['C1', '2.2', 'bot', 'k'])
    hub.add('runs', ['c', 'k'])
    assert.deepEqual(hub.text('runs').split('\n').filter(Boolean).map(l => l.split('\t')[1]), ['a', 'b', 'c'])
    assert.deepEqual(hub.text('runs').split('\n').filter(Boolean).map(l => l.split('\t')[1]), ['a', 'b', 'c'])
    assert.deepEqual(hub.text('runs', '2026-11-09T00:00:01.000Z').split('\n').filter(Boolean).map(l => l.split('\t')[1]), ['b'])
  })
  test('the opener hears each row added, with its cells as written', () => {
    const got: string[] = []
    const l = openLedgers(dir(), undefined, undefined, (name, cells) => { got.push(`${name} ${cells.join('|')}`) })
    l.add('posted', ['C1', '1.1', 'two\nlines'])
    assert.deepEqual(got, ['posted C1|1.1|two\nlines'])
  })
  test('a failed write is logged, never thrown: a ledger must not block a reply', () => {
    const l = openLedgers(dir())
    l.close()
    assert.doesNotThrow(() => l.add('posted', ['C1', '1.1', 'bot', 'k']))
  })
})

test('the hub store waits for a pane holding the write lock instead of failing', async () => {
  const { openStore } = await import('../store.ts')
  const { spawn } = await import('node:child_process')
  const d = dir()
  const store = openStore(`${d}/kage.db`)
  openLedgers(d).close()
  const holder = spawn(process.execPath, ['-e', `const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync(${JSON.stringify(`${d}/kage.db`)}); db.exec('begin immediate'); console.log('locked'); setTimeout(() => { db.exec('commit'); process.exit(0) }, 300)`])
  await new Promise(r => holder.stdout.once('data', r))
  assert.equal(store.take('slack:CTEST:1.1', 'slack', 'x', 1), true)
  await new Promise(r => holder.once('exit', r))
})

describe('the event log lives in kage.db beside the ledgers', () => {
  test('an event is stored as one short row and read back by day', () => {
    let at = '2026-11-14T09:00:00.000Z'
    const l = openLedgers(dir(), () => at)
    l.event({ kind: 'run.start', who: 'deploys', trace: 't1', chain: 'c1', detail: 'job kagelet-deploys\nsecond line' })
    at = '2026-11-15T09:00:00.000Z'
    l.event({ kind: 'run.end', who: 'deploys', trace: 't1', detail: 'ok', transcript: '/p/s.jsonl' })
    assert.deepEqual(l.events('2026-11-14'), [{ at: '2026-11-14T09:00:00.000Z', kind: 'run.start', who: 'deploys', trace: 't1', chain: 'c1', detail: 'job kagelet-deploys second line', transcript: '' }])
    assert.equal(l.events('2026-11-15')[0]!.transcript, '/p/s.jsonl')
  })
  test('every grant row is also an event, naming its tools: Kage\'s read grant, the owner\'s card, a standing approval, a refusal, a revoke', () => {
    const l = openLedgers(dir(), () => '2026-11-14T09:00:00.000Z')
    l.add('grants', ['calls', 'read', 'read tools: Kage grants them with no card', 'WebSearch, db_read'])
    l.add('grants', ['calls', 'granted', 'the owner said yes on the card', 'mcp__gmail__send'])
    l.add('grants', ['other', 'standing', 'the owner\'s standing approval covers it', 'mcp__gmail__send'])
    l.add('grants', ['calls', 'refused', "not the owner's task", 'mcp__stripe__create_refund'])
    l.add('grants', ['other', 'revoked', 'the owner revoked its standing approval', 'mcp__gmail__send'])
    l.add('grants', ['old', 'granted', 'the owner said yes on the card'])
    assert.deepEqual(l.events('2026-11-14').map(e => [e.kind, e.who, e.detail]), [
      ['grant', 'calls', 'WebSearch, db_read read: read tools: Kage grants them with no card'],
      ['grant', 'calls', 'mcp__gmail__send: the owner said yes on the card'],
      ['grant', 'other', 'mcp__gmail__send standing: the owner\'s standing approval covers it'],
      ['refusal', 'calls', "mcp__stripe__create_refund: not the owner's task"],
      ['revoke', 'other', 'mcp__gmail__send revoked: the owner revoked its standing approval'],
      ['grant', 'old', 'db_read: the owner said yes on the card'],
    ])
  })
  test('a cost flag is an event too (#96)', () => {
    const l = openLedgers(dir(), () => '2026-11-14T09:00:00.000Z')
    l.add('reports', ['cost:other', 'other: spent $0.90 today, over 3x its 7-day average of $0.10', ''])
    l.add('reports', ['other', 'all green', ''])
    assert.deepEqual(l.events('2026-11-14').map(e => [e.kind, e.who, e.detail]), [
      ['cost-flag', 'other', 'other: spent $0.90 today, over 3x its 7-day average of $0.10'],
    ])
  })
  test('every posted row is also a post event with its kind, token and channel type, never its channel, thread or text (#242)', () => {
    const l = openLedgers(dir(), () => '2026-11-14T09:00:00.000Z')
    l.add('posted', ['C0TEST1', '1.1', 'bot', 'C0TEST1:0.5'])
    l.add('posted', ['G0TEST2', '1.2', 'owner', 'G0TEST2:0.5', 'deploys'])
    l.add('posted', ['D0TEST3', '1.3', 'card', 'card-9'])
    l.add('posted', ['G0TEST2', '1.4', 'people'])
    l.add('posted', ['C0TEST1', '1.5', 'canvas', 'C0TEST1:0.5'])
    l.add('posted', ['C0TEST1', '1.6', 'bot', 'C0TEST1:0.5'], 'notice:limit')
    l.add('posted', ['C0TEST1', '1.1', 'deleted'])
    assert.deepEqual(l.events('2026-11-14').map(e => [e.kind, e.who, e.detail]), [
      ['post', 'hub', 'reply bot channel'],
      ['post', 'hub', 'reply owner group'],
      ['post', 'hub', 'card bot dm'],
      ['post', 'hub', 'people owner group'],
      ['post', 'hub', 'canvas bot channel'],
      ['post', 'hub', 'notice:limit bot channel'],
    ])
  })
  test('pruning folds each day older than the cutoff into one summary row, keeps newer days, and keeps summaries', () => {
    let at = '2026-10-01T09:00:00.000Z'
    const l = openLedgers(dir(), () => at)
    l.event({ kind: 'tool', who: 'a', trace: 't', detail: 'WebSearch' })
    l.event({ kind: 'tool', who: 'b', trace: 't', detail: 'WebFetch' })
    l.event({ kind: 'run.end', who: 'a', trace: 't', detail: 'ok' })
    at = '2026-11-14T09:00:00.000Z'
    l.event({ kind: 'tool', who: 'a', trace: 't', detail: 'WebSearch' })
    l.pruneEvents('2026-10-15T00:00:00.000Z')
    const old = l.events('2026-10-01')
    assert.equal(old.length, 1)
    assert.equal(old[0]!.kind, 'day-summary')
    assert.deepEqual(old[0]!.detail.split(', ').sort(), ['run.end 1', 'tool 2'])
    assert.equal(l.events('2026-11-14').length, 1)
    l.pruneEvents('2026-11-01T00:00:00.000Z')
    assert.equal(l.events('2026-10-01').length, 1)
  })
})

describe('pruning runs every hour, so it folds only whole days', () => {
  test('a cutoff in the middle of a day leaves that day alone; the next day folds it into one row', () => {
    let at = '2026-10-01T03:00:00.000Z'
    const l = openLedgers(dir(), () => at)
    l.event({ kind: 'tool', who: 'a', trace: 't', detail: 'WebSearch' })
    at = '2026-10-01T20:00:00.000Z'
    l.event({ kind: 'tool', who: 'a', trace: 't', detail: 'WebSearch' })
    l.pruneEvents('2026-10-01T10:00:00.000Z')
    l.pruneEvents('2026-10-01T21:00:00.000Z')
    assert.deepEqual(l.events('2026-10-01').map(e => e.kind), ['tool', 'tool'])
    l.pruneEvents('2026-10-02T05:00:00.000Z')
    assert.deepEqual(l.events('2026-10-01').map(e => [e.kind, e.detail]), [['day-summary', 'tool 2']])
  })
})

describe('runs: each event lands on the trace of the run its session is in', () => {
  test('a run starts once, its tool calls and report share its trace, and its end says whether it reported', () => {
    const l = openLedgers(dir(), () => '2026-11-14T09:00:00.000Z')
    let n = 0
    const runs = runEvents(l, () => `t${++n}`, () => 0)
    const key = 'C1:5.5#side-kagelet-deploys'
    runs.start(key, 'scheduled')
    runs.start(key, 'owner')
    runs.emit(key, 'tool', 'WebSearch')
    runs.emit(key, 'report', 'ok')
    runs.end(key, '$0.10', '/p/s.jsonl')
    runs.end(key, '$0.00')
    runs.start('C1:5.5', 'owner')
    runs.end('C1:5.5', '$0.01')
    runs.emit('C1:5.5', 'tool', 'WebFetch')
    runs.emit('C1:5.5', 'owner-note', '5 characters')
    assert.deepEqual(l.events('2026-11-14').map(e => [e.kind, e.who, e.trace, e.detail, e.transcript]), [
      ['run.start', 'deploys', 't1', 'scheduled', ''],
      ['tool', 'deploys', 't1', 'WebSearch', ''],
      ['report', 'deploys', 't1', 'ok', ''],
      ['run.end', 'deploys', 't1', '$0.10, reported, ms=0', '/p/s.jsonl'],
      ['run.start', 'C1:5.5', 't2', 'owner', ''],
      ['run.end', 'C1:5.5', 't2', '$0.01, no report, ms=0', ''],
      ['run.start', 'C1:5.5', 't3', 'next turn', ''],
      ['tool', 'C1:5.5', 't3', 'WebFetch', ''],
      ['owner-note', 'C1:5.5', 't3', '5 characters', ''],
    ])
  })
  test('a run end says how long it took, and how long until its first post when it posted', () => {
    const l = openLedgers(dir(), () => '2026-11-14T09:00:00.000Z')
    let now = 1000
    const runs = runEvents(l, () => 't1', () => now)
    runs.start('C1:5.5', 'task from the teammate')
    now = 5200
    runs.posted('C1:5.5')
    now = 9000
    runs.posted('C1:5.5')
    now = 31_000
    runs.end('C1:5.5', '$0.19')
    runs.posted('C9:1.1')
    assert.equal(l.events('2026-11-14').at(-1)!.detail, '$0.19, no report, ms=30000 first_post_ms=4200')
  })
  test('a run is silent once: 90 seconds after a person asked, with nothing posted', () => {
    let now = 0
    const runs = runEvents(openLedgers(dir(), () => '2026-11-14T09:00:00.000Z'), () => 't1', () => now)
    const ask = (key: string, waits: boolean) => { now = 0; runs.started(key, { waits }, 'owner', false) }
    ask('C1:1.1', true)
    now = 89_999
    assert.equal(runs.silent('C1:1.1'), false)
    now = 90_000
    assert.deepEqual([runs.silent('C1:1.1'), runs.silent('C1:1.1')], [true, false])
    ask('C1:2.2', true)
    runs.posted('C1:2.2')
    ask('C1:3.3', false)
    now = 600_000
    assert.deepEqual(['C1:2.2', 'C1:3.3', 'C9:9.9'].map(runs.silent), [false, false, false])
    runs.end('C1:1.1', '$0.01')
    ask('C1:1.1', true)
    now = 90_000
    assert.equal(runs.silent('C1:1.1'), true)
  })
  test('a scheduled run starts fresh: a run left open (its session cut) ends as cut first', () => {
    const l = openLedgers(dir(), () => '2026-11-14T09:00:00.000Z')
    let n = 0
    const runs = runEvents(l, () => `t${++n}`, () => 0)
    runs.start('k', 'scheduled', { fresh: true, chain: 'c1' })
    runs.start('k', 'scheduled', { fresh: true })
    assert.deepEqual(l.events('2026-11-14').map(e => [e.kind, e.trace, e.chain, e.detail]), [
      ['run.start', 't1', 'c1', 'scheduled'],
      ['run.end', 't1', 'c1', 'cut: no result, no report, ms=0'],
      ['run.start', 't2', '', 'scheduled'],
    ])
  })
})

test('a run tells the chain router whether it reported or had a call refused, and takes a chain id and hops', () => {
  const runs = runEvents(openLedgers(dir(), () => '2026-11-14T09:00:00.000Z'), () => 't1')
  runs.start('k', 'scheduled', { fresh: true })
  runs.emit('k', 'refusal', 'Bash: no')
  assert.deepEqual(runs.of('k'), { trace: 't1', chain: '', hops: 0, reported: false, refused: true })
  runs.of('k')!.chain = 't1'
  runs.emit('k', 'handoff', 'to b, note: ok')
  runs.end('k', '$0.00')
  assert.equal(runs.of('k'), undefined)
  runs.start('k', 'scheduled', { fresh: true, chain: 'c1', hops: 2 })
  assert.deepEqual([runs.of('k')!.chain, runs.of('k')!.hops], ['c1', 2])
})

test("a turn's cost row keeps its tokens, and a turn with none still records its cost (#505)", () => {
  const l = openLedgers(dir())
  const record = costRecorder(l)
  record('C1:1.1', 0.5, false, { input: 2, cacheWrite: 4550, cacheRead: 8966, output: 71, who: 'owner' })
  record('C1:1.1', 0.75, false)
  assert.deepEqual(costRows(l.text('costs')).map(r => [r.usd, r.tokens?.cacheRead]), [[0.5, 8966], [0.25, undefined]])
})

test("a turn's cost row keeps its model when the turn named one, and an older row reads with none (#283)", () => {
  const l = openLedgers(dir())
  const record = costRecorder(l)
  record('C1:1.1', 0.5, false, { input: 2, cacheWrite: 0, cacheRead: 0, output: 1, who: 'owner', model: 'claude-haiku-x' })
  record('C1:2.2', 0.25, false, { input: 2, cacheWrite: 0, cacheRead: 0, output: 1, who: 'owner' })
  assert.deepEqual(costRows(l.text('costs')).map(r => [r.key, r.tokens?.model, r.tokens?.who]), [['C1:1.1', 'claude-haiku-x', 'owner'], ['C1:2.2', undefined, 'owner']])
})

test('the first turn of a new session counts in full, even when the old session in that place cost less', () => {
  const rows: string[][] = []
  const spent = costRecorder({ text: () => '2026-11-06T01:00:00Z\tdm#side-dream\t2\t2\n', add: (_n: string, r: string[]) => void rows.push(r) } as never)
  assert.equal(spent('dm#side-dream', 3, false, undefined, 'night-2'), 3)
  assert.equal(spent('dm#side-dream', 3.5, false, undefined, 'night-2'), 0.5)
  assert.equal(spent('dm#side-dream', 4, false, undefined, 'night-3'), 4)
  assert.equal(spent('dm#side-dream', 4.25, true, undefined, 'night-3'), 0.25)
})

const used = (input: number) => ({ input, cacheWrite: 0, cacheRead: 0, output: 0, who: 'scheduled' })
const booked = (l: ReturnType<typeof openLedgers>) => costRows(l.text('costs')).map(r => [r.usd, r.total, r.estimated])

test('after a restart, a resumed session that reports less than before books an estimate from its own tokens', () => {
  const l = openLedgers(dir())
  costRecorder(l)('C1:1.1', 30, false, used(1000), 's1')
  const record = costRecorder(l)
  assert.deepEqual(record('C1:1.1', 29, true, used(100), 's1'), 3)
  assert.deepEqual(record('C1:1.1', 31, true, used(100), 's1'), 2)
  assert.deepEqual(booked(l), [[30, 30, false], [3, 29, true], [2, 31, false]])
})

test('a new session reopened before its first result books an estimate, whether it reports less or more than the last one', () => {
  const l = openLedgers(dir())
  const record = costRecorder(l)
  record('C1:1.1', 30, false, used(1000), 's1')
  assert.deepEqual(record('C1:1.1', 2, true, used(70), 's2'), 2)
  record('C1:2.2', 30, false, used(1000), 's1')
  assert.deepEqual(record('C1:2.2', 40, true, used(100), 's2'), 3)
})

test('a resumed thread with no row books its turn at the last rate any thread paid, not its whole history', () => {
  const l = openLedgers(dir())
  const record = costRecorder(l)
  record('C1:1.1', 2, false, used(1000), 's1')
  assert.equal(record('C1:2.2', 801, true, used(500), 's2'), 1)
  assert.deepEqual(booked(l).at(-1), [1, 801, true])
  assert.equal(costRecorder(openLedgers(dir()))('C1:3.3', 801, true, used(500), 's3'), 801)
})

test("a run end says how the turn ended, how it started and how often it compacted, and whether its cost is an estimate", () => {
  const l = openLedgers(dir(), () => '2026-11-14T09:00:00.000Z')
  const runs = runEvents(l, () => 't1', () => 0)
  runs.start('k', 'task from the owner')
  runs.result('k', { outcome: 'offline', start: 'resumed', compactions: 2 })
  runs.end('k', '$0.10')
  runs.start('k', 'task from the owner')
  runs.result('k', { outcome: 'ok', start: 'warm', compactions: 0, estimated: true })
  runs.end('k', '$3.00')
  runs.result('gone', { outcome: 'ok', start: 'new', compactions: 0 })
  assert.deepEqual(l.events('2026-11-14').filter(e => e.kind === 'run.end').map(e => e.detail), [
    '$0.10, no report, ms=0 outcome=offline start=resumed compactions=2',
    '$3.00, no report, ms=0 outcome=ok start=warm cost=estimated',
  ])
})

test('an answer to an approval card is an event with the answer only', () => {
  const l = openLedgers(dir(), () => '2026-11-14T09:00:00.000Z')
  l.add('card-verdicts', ['C1:5.5', 'Bash', 'git push', 'fp1', 'deny', ''])
  assert.deepEqual(l.events('2026-11-14').map(e => [e.kind, e.who, e.detail]), [['card', 'hub', 'answered deny']])
})

const memory = () => { const l = openLedgers(dir()); return { l, rows: () => l.eventsAfter(0, 100).map(e => [e.kind, e.who, e.detail.replace(/ms=\d+/, 'ms=N')]) } }

test('a scheduled task that reaches a busy thread joins its open run, and on an idle one starts its own', () => {
  const { l, rows } = memory()
  const runs = runEvents(l, () => 't', () => 0)
  runs.started('k', {}, 'owner', false)
  runs.started('k', { scheduled: true, job: 'j1' }, 'owner', true)
  assert.deepEqual(rows(), [['run.start', 'k', 'task from the owner']])
  runs.started('k', { scheduled: true, job: 'j1' }, 'owner', false)
  assert.deepEqual(rows().slice(1), [['run.end', 'k', 'cut: no result, no report, ms=N'], ['run.start', 'k', 'scheduled j1']])
})
