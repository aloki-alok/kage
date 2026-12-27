import { test } from 'node:test'
import assert from 'node:assert/strict'
import { statsData, statsLines } from '../stats.ts'
import type { KageEvent } from '../events.ts'

const DAY = 86_400_000
const now = new Date(2026, 10, 15, 12, 0).getTime()
const ev = (at: number, kind: KageEvent['kind'], trace: string, who = 'C0TEST1:1.1'): KageEvent =>
  ({ at: new Date(at).toISOString(), kind, who, trace, chain: '', detail: '', transcript: '' })

test('spend and turns per day, spend per connector, runs, refusals, turn time and hub starts', () => {
  const lines = statsLines({
    days: 2, now,
    costs: [
      { at: now - 1000, key: 'C0TEST1:1.1', usd: 1.5 },
      { at: now - 2000, key: 'mail:<a@x>', usd: 0.5 },
      { at: now - DAY, key: 'C0TEST1:1.1#side-kagelet-deploys', usd: 2 },
      { at: now - 5 * DAY, key: 'C0TEST1:1.1', usd: 99 },
    ],
    events: [
      ev(now - 60_000, 'run.start', 't1'), ev(now - 30_000, 'run.end', 't1'),
      ev(now - 200_000, 'run.start', 't2'), ev(now - 80_000, 'run.end', 't2'),
      ev(now - 10_000, 'run.start', 't3'),
      ev(now - 5000, 'refusal', 't3'),
    ],
    boots: [now - 3600_000, now - DAY - 1000],
  })
  const text = lines.join('\n')
  assert.match(text, /^Last 2 days: \$4\.00 over 3 turns/)
  assert.match(text, /11-15 +\$2\.00 +2 turns$/m)
  assert.match(text, /11-14 +\$2\.00 +1 turn$/m)
  assert.match(text, /hub: 1 start in the last 24 h/)
  assert.match(text, /slack \$1\.50 · email \$0\.50 · kagelets \$2\.00/)
  assert.match(text, /runs: 3 started, 2 ended, 1 refusal/)
  assert.match(text, /turn time: p50 30s, p90 2m/)
  assert.doesNotMatch(text, /99/)
})

test('tokens per turn: the total, the share read from cache, and each kind of thread; older rows are counted apart (#505)', () => {
  const t = (input: number, cacheWrite: number, cacheRead: number, output: number, who: string) => ({ input, cacheWrite, cacheRead, output, who })
  const text = statsLines({
    days: 1, now, events: [], boots: [],
    costs: [
      { at: now - 1000, key: 'C0TEST1:1.1', usd: 1, tokens: t(10, 2000, 18_000, 500, 'owner') },
      { at: now - 2000, key: 'C0TEST1:1.1#side-kagelet-calls', usd: 0.5, tokens: t(0, 10_000, 70_000, 1500, 'kagelet') },
      { at: now - 3000, key: 'C0TEST1:2.2', usd: 0.2 },
    ],
  }).join('\n')
  assert.match(text, /tokens: 100k in, 88% read from cache, 2k out over 2 turns \(1 turn from before tokens were kept\)/)
  assert.match(text, /by kind: kagelet 80k · owner 20k$/m)
  assert.match(text, /11-15 +\$1\.70 +3 turns  100k tokens in$/m)
})

test('spend by model over turns that named one, and no line when none did (#283)', () => {
  const t = (model?: string) => ({ input: 1, cacheWrite: 0, cacheRead: 0, output: 1, who: 'kagelet', ...model && { model } })
  const costs = [
    { at: now - 2000, key: 'C0TEST1:1.1', usd: 0.25, tokens: t('claude-haiku-x') },
    { at: now - 1000, key: 'C0TEST1:1.1', usd: 1.5, tokens: t('claude-opus-x') },
    { at: now - 3000, key: 'C0TEST1:1.1', usd: 0.25, tokens: t('claude-haiku-x') },
    { at: now - 4000, key: 'C0TEST1:1.1', usd: 9, tokens: t() },
  ]
  const text = statsLines({ days: 1, now, events: [], boots: [], costs }).join('\n')
  assert.match(text, /^by model: claude-opus-x \$1\.50 over 1 turn · claude-haiku-x \$0\.50 over 2 turns$/m)
  assert.doesNotMatch(statsLines({ days: 1, now, events: [], boots: [], costs: [costs[3]!] }).join('\n'), /by model/)
})

test('turns whose cost is an estimate are counted in the total and said to be estimates', () => {
  const costs = [{ at: now - 1000, key: 'C0TEST1:1.1', usd: 1 }, { at: now - 2000, key: 'C0TEST1:1.1', usd: 2, estimated: true }]
  assert.match(statsLines({ days: 1, now, events: [], boots: [], costs }).join('\n'), /^Last 1 day: \$3\.00 over 2 turns \(1 with an estimated cost\)$/m)
  assert.equal(statsData({ days: 1, now, events: [], boots: [], costs }).estimatedCostTurns, 1)
})

test('how turns ended is counted over the window, a cut turn too, and rows with no outcome are left out', () => {
  const end = (detail: string): KageEvent => ({ ...ev(now - 1000, 'run.end', 't'), detail })
  const events = [end('$0.10, no report, ms=1 outcome=ok start=new'), end('$0.10, no report, ms=1 outcome=ok'), end('$0.10, no report, ms=1 outcome=api_error'),
    end('cut: no result, no report, ms=0'), end('$0.10, no report, ms=1 outcome=nothing_posted'), end('$0.10, no report')]
  assert.match(statsLines({ days: 1, now, events, boots: [], costs: [] }).join('\n'), /^turns ended: 2 ok, 1 api error, 1 nothing posted, 1 cut$/m)
  assert.deepEqual(statsData({ days: 1, now, events, boots: [], costs: [] }).outcomes, { ok: 2, api_error: 1, cut: 1, nothing_posted: 1 })
  assert.doesNotMatch(statsLines({ days: 1, now, events: [end('$0.10, no report')], boots: [], costs: [] }).join('\n'), /turns ended/)
})

test('nothing recorded says so', () => {
  assert.deepEqual(statsLines({ days: 7, now, costs: [], events: [], boots: [] }), ['Last 7 days: nothing spent, no runs, no hub starts.'])
})

test('reports to the Kage repo: each outcome counted over the window, and no line when there were none (#543)', () => {
  const row = (at: number, outcome: string) => [new Date(at).toISOString(), 'C0TEST1:1.1', 'bug', outcome, 'a/kage', ''].join('\t')
  const reports = [
    row(now - 1000, 'filed'), row(now - 2000, 'filed'), row(now - 3000, 'commented'), row(now - 4000, 'link'),
    row(now - 5000, 'denied'), row(now - 6000, 'capped'), row(now - 7000, 'failed'), row(now - 5 * DAY, 'filed'),
  ].join('\n')
  const text = statsLines({ days: 2, now, costs: [], events: [], boots: [], reports }).join('\n')
  assert.match(text, /^reports to the Kage repo: 2 filed, 1 seen again, 1 by link, 1 denied, 1 capped, 1 failed$/m)
  const one = statsLines({ days: 2, now, costs: [], events: [], boots: [], reports: row(now - 1000, 'denied') }).join('\n')
  assert.match(one, /^reports to the Kage repo: 1 denied$/m)
  assert.doesNotMatch(statsLines({ days: 2, now, costs: [{ at: now - 1, key: 'C0TEST1:1.1', usd: 1 }], events: [], boots: [], reports: row(now - 5 * DAY, 'filed') }).join('\n'), /reports/)
})

test('statsData gives the numbers behind the lines, for --json', () => {
  const d = statsData({
    days: 2, now,
    costs: [
      { at: now - 1000, key: 'C0TEST1:1.1', usd: 1.5, tokens: { input: 100, cacheWrite: 0, cacheRead: 900, output: 40, who: 'owner', model: 'claude-opus-5-5' } },
      { at: now - DAY, key: 'mail:<a@x>', usd: 0.5 },
    ],
    events: [ev(now - 60_000, 'run.start', 't1'), ev(now - 30_000, 'run.end', 't1'), ev(now - 5000, 'refusal', 't1')],
    boots: [now - 3600_000],
  })
  assert.equal(d.days, 2)
  assert.equal(d.usd, 2)
  assert.equal(d.turns, 2)
  assert.deepEqual(d.perDay.map(p => [p.day.slice(5), p.usd, p.turns]), [['11-15', 1.5, 1], ['11-14', 0.5, 1]])
  assert.deepEqual(d.byConnector, { slack: 1.5, email: 0.5 })
  assert.deepEqual(d.tokens, { in: 1000, cacheRead: 900, out: 40, turns: 1, turnsBefore: 1, byKind: { owner: 1000 } })
  assert.deepEqual(d.byModel, [{ model: 'claude-opus-5-5', usd: 1.5, turns: 1 }])
  assert.deepEqual(d.runs, { started: 1, ended: 1, refusals: 1 })
  assert.deepEqual(d.turnTimeMs, { p50: 30_000, p90: 30_000 })
  assert.equal(d.hubStarts24h, 1)
  assert.deepEqual(d.reports, {})
})

test('posts per kind over the window with their tokens and channel types, and how many were edited or deleted later (#242)', () => {
  const post = (at: number, detail: string): KageEvent => ({ ...ev(at, 'post', ''), detail })
  const events = [
    post(now - 1000, 'reply bot channel'), post(now - 2000, 'reply bot channel'), post(now - 3000, 'reply owner group'),
    post(now - 4000, 'notice:slackDown bot dm'), post(now - 5000, 'card bot dm'), post(now - 6000, 'ack-skipped none channel'),
    post(now - 7000, 'people owner group'), post(now - 8000, 'edited bot channel'), post(now - 9000, 'deleted owner group'),
    post(now - 9 * DAY, 'reply bot channel'),
  ]
  const lines = statsLines({ days: 7, now, costs: [], events, boots: [] })
  const at = lines.indexOf('posts by kind:')
  assert.deepEqual(lines.slice(at, at + 7), [
    'posts by kind:',
    '  reply                3  bot 2 · owner 1  channel 2 · group 1',
    '  notice:slackDown     1  bot 1  dm 1',
    '  card                 1  bot 1  dm 1',
    '  ack-skipped          1  none 1  channel 1',
    '  people               1  owner 1  group 1',
    '  later: 1 edited, 1 deleted',
  ])
  const posts = statsData({ days: 7, now, costs: [], events, boots: [] }).posts
  assert.deepEqual(posts?.byKind[0], { kind: 'reply', count: 3, byToken: { bot: 2, owner: 1 }, byChannel: { channel: 2, group: 1 } })
  assert.deepEqual([posts?.edited, posts?.deleted], [1, 1])
  assert.equal(statsData({ days: 7, now, costs: [], events: [], boots: [] }).posts, null)
  assert.doesNotMatch(statsLines({ days: 7, now, costs: [{ at: now - 1, key: 'C0TEST1:1.1', usd: 1 }], events: [], boots: [] }).join('\n'), /posts by kind/)
})
