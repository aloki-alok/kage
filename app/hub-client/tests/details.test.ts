import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ChatEntry } from '../../../src/core/app-contract.ts'
import { chatOutcome, readKageletInfo, readPeople, readSpend } from '../details.ts'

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
    links: [{ href: 'https://github.com/acme/app/pull/42', label: 'acme/app#42' }, { href: 'https://grafana.example/d/x', label: 'grafana.example' }],
    scheduled: 1,
    failed: 1,
    steps: 7,
    moreLinks: 0,
  })
})

test('a chat that cites many links shows the first eight and counts the rest', () => {
  const urls = Array.from({ length: 11 }, (_, i) => `https://example.com/${i}`).join(' ')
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
  assert.deepEqual(readKageletInfo(200, { name: 'seo' }), { kind: 'failed', why: 'Kage sent something the app could not show. Try again, or update with kage update.' })
})

test("today's spend is read at the boundary, and the average is left out when Kage has none", () => {
  assert.deepEqual(readSpend(200, { type: 'spend', today: 2.5, turns: 4, average: 3 }), { today: 2.5, turns: 4, average: 3 })
  assert.deepEqual(readSpend(200, { type: 'spend', today: 0, turns: 0 }), { today: 0, turns: 0 })
  assert.equal(readSpend(503, null), undefined)
  assert.equal(readSpend(200, { today: 'x' }), undefined)
})

test('the names Kage knows are read at the boundary, keeping only Slack ids with a name', () => {
  assert.deepEqual(readPeople(200, { type: 'people', names: { U0TEST1: 'Bo Test', U0TEST2: 7, nope: 'x' } }), { U0TEST1: 'Bo Test' })
  assert.deepEqual(readPeople(401, null), {})
})
