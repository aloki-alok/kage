import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ChatEntry } from '../../../src/core/app-contract.ts'
import { chatOutcome, libraryOf, newerNames, readKageletInfo, readPeople, readSpend, kageletLines } from '../details.ts'

const step = (id: string, tool: string, title: string, at = 0): ChatEntry => ({ kind: 'step', at, id, tool, title, detail: title })
const result = (of: string, text: string, failed = false, at = 0): ChatEntry => ({ kind: 'result', at, of, text, failed, images: 0 })

test("a chat's outcome says what Kage changed: replies, files it edited, links it made or cited, jobs it set, and steps that failed", () => {
  const entries: ChatEntry[] = [
    { kind: 'asked', at: 1_000, text: 'fix the dial bug' },
    step('a', 'Edit', '/repo/src/dial.ts'), step('b', 'Write', '/repo/src/dial.test.ts'), step('c', 'Edit', '/repo/src/dial.ts'),
    step('d', 'Bash', 'gh pr create --fill'), result('d', 'https://github.com/acme/app/pull/42\n'),
    step('e', 'Bash', 'npm test'), result('e', 'boom', true),
    step('f', 'schedule', 'check the PR in an hour'),
    step('g', 'Read', '/repo/README.md'), step('h', 'ToolSearch', 'select:Foo'), result('h', 'no match', true),
    { kind: 'reply', at: 61_000, text: 'Opened https://github.com/acme/app/pull/42 and see <https://grafana.example/d/x|the board>.' },
  ]
  assert.deepEqual(chatOutcome(entries), {
    replies: 1,
    files: ['/repo/src/dial.ts', '/repo/src/dial.test.ts'],
    links: [{ href: 'https://github.com/acme/app/pull/42', label: 'acme/app#42' }],
    scheduled: 1,
    failed: 1,
    steps: 7,
    moreLinks: 0,
  })
})

test('the library gathers screenshots, sent and attached files, and edited files, newest first, grouped by week', () => {
  const now = 100 * 24 * 3600_000, week = 7 * 24 * 3600_000;
  const entries: ChatEntry[] = [
    { kind: 'asked', at: now - 1000, text: 'look at this', files: [{ name: 'board.png', type: 'image/png', ref: 'C1_1.1/board.png' }] },
    step('a', 'Edit', '/repo/src/dial.ts', now - 2000),
    step('b', 'Edit', '/repo/src/dial.ts', now - 500),
    { kind: 'sent', at: now - 3000, id: 's1', name: 'report.pdf', ref: 'C1_1.1/report.pdf' },
    { kind: 'result', at: now - 4000, of: 'c', text: 'look', failed: false, images: 1, shots: ['shots/ab12cd34ef56ab78.png'] },
    step('d', 'Write', '/repo/notes.md', now - week - 5000),
  ];
  const groups = libraryOf(entries, now);
  assert.deepEqual(groups.map(g => [g.label, g.rows.map(r => r.name)]), [
    ['This week', ['dial.ts', 'board.png', 'report.pdf', 'ab12cd34ef56ab78.png']],
    ['Older', ['notes.md']],
  ]);
  const shot = groups[0]!.rows.find(r => r.name === 'ab12cd34ef56ab78.png')!;
  assert.deepEqual([shot.picture, shot.ref], [true, 'shots/ab12cd34ef56ab78.png']);
  const dial = groups[0]!.rows.find(r => r.name === 'dial.ts')!;
  assert.deepEqual([dial.picture, dial.at, dial.sub], [false, now - 500, '/repo/src']);
  assert.deepEqual(libraryOf([], now), []);
})

test('a chat that cites many links shows the first eight and counts the rest', () => {
  const urls = Array.from({ length: 11 }, (_, i) => `https://github.com/acme/app/pull/${i}`).join(' ')
  const o = chatOutcome([{ kind: 'reply', at: 0, text: urls }])
  assert.deepEqual([o.links.length, o.moreLinks], [8, 3])
})

test('a chat with nothing done yet has an empty outcome', () => {
  assert.deepEqual(chatOutcome([{ kind: 'asked', at: 0, text: 'hi' }]), { replies: 0, files: [], links: [], scheduled: 0, failed: 0, steps: 0, moreLinks: 0 })
})

test("a kagelet's details are read at the boundary: bad runs are dropped, and a refusal says why", () => {
  const body = { type: 'kageletInfo', name: 'seo', job: 'track rank', objective: 'rank top 3', runs: [{ at: 1, usd: 0.2, status: 'ok', report: 'rank 3' }, { at: 'x' }, { at: 2, usd: 0, status: 'weird', report: '' }] }
  assert.deepEqual(readKageletInfo(200, body), { kind: 'info', info: { name: 'seo', job: 'track rank', objective: 'rank top 3', runs: [{ at: 1, usd: 0.2, status: 'ok', report: 'rank 3' }] } })
  assert.deepEqual(readKageletInfo(403, { refused: 'no kagelet is named seo' }), { kind: 'failed', why: 'No kagelet is named seo.' })
  assert.deepEqual(readKageletInfo(200, { name: 'seo' }), { kind: 'failed', why: 'Kage sent something the app could not show. Try again. If it stays, open Settings, then Kage, then More options, and press Update.' })
})

test("today's spend is read at the boundary, and the average is left out when Kage has none", () => {
  assert.deepEqual(readSpend(200, { type: 'spend', today: 2.5, turns: 4, average: 3 }), { today: 2.5, turns: 4, average: 3 })
  assert.deepEqual(readSpend(200, { type: 'spend', today: 0, turns: 0 }), { today: 0, turns: 0 })
  assert.equal(readSpend(503, null), undefined)
  assert.equal(readSpend(200, { today: 'x' }), undefined)
})

test('the names Kage knows are read at the boundary, keeping only Slack ids with a name', () => {
  assert.deepEqual(readPeople(200, { type: 'people', names: { U0TEST1: 'Bo Test', U0TEST2: 7, nope: 'x' } }), { U0TEST1: 'Bo Test' })
  assert.equal(readPeople(401, null), undefined)
})

test('a kagelet report and goal show emoji', () => {
  const read = readKageletInfo(200, { name: 'digest', job: 'do :bug:', objective: ':dart: fewer bugs', runs: [{ at: 1, usd: 0, status: 'ok', report: ':white_check_mark: done' }] })
  assert.deepEqual(read.kind === 'info' && [read.info.objective, read.info.runs[0]!.report], ['🎯 fewer bugs', '✅ done'])
})

test('names stay when a request for them fails, and a changed name of the same count lands', () => {
  const before = { U0TEST1: 'Bo Test' }
  assert.equal(newerNames(before, undefined), before)
  assert.equal(newerNames(before, { U0TEST1: 'Bo Test' }), before)
  assert.deepEqual(newerNames(before, { U0TEST1: 'Bo Example' }), { U0TEST1: 'Bo Example' })
})

test('a kagelet says its schedule once, and still says it while paused or broken', () => {
  assert.deepEqual(kageletLines({ state: 'runs', after: 'mail-scan' }), { state: 'Runs after mail-scan' })
  assert.deepEqual(kageletLines({ state: 'runs', cron: '0 6 * * *' }), { state: 'Runs daily at 06:00' })
  assert.deepEqual(kageletLines({ state: 'runs' }), { state: 'Runs on schedule' })
  assert.deepEqual(kageletLines({ state: 'paused', cron: '0 6 * * *' }), { state: 'Paused', schedule: 'Runs daily at 06:00' })
  assert.deepEqual(kageletLines({ state: 'broken', error: 'no such tool', after: 'mail-scan' }), { state: 'Broken: no such tool', schedule: 'Runs after mail-scan' })
})
