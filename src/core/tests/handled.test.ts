import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { answeredAsk, openWaiting, ownerMayBeAsked, tsvRow } from '../ledgers.ts'
import { handledAsks, pullNamed } from '../handled.ts'
import { inboxItems } from '../inbox.ts'

const T = 'C0TEST1:5.5', NOW = Date.parse('2026-12-25T10:00:00Z')
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString()
const rows = (...list: [number, ...(string | undefined)[]][]) => list.map(([ago, ...cells]) => tsvRow([at(ago), ...cells])).join('')
const open = (tsv: string) => openWaiting(tsv).map(i => i.what)

describe('a question handled somewhere else', () => {
  const asked = rows([90, 'open', T, 'l', 'Merge it?', '', '', '', '', 'Yes, merging.', '', '["Yes","No"]'], [80, 'open', T, 'l', 'Which region?'])

  test('leaves the waiting list alone or with its reason, and the others stay', () => {
    const tsv = asked + rows([10, 'settled', T, '', 'Merge it?', 'The pull request was merged'])
    assert.deepEqual(open(tsv), ['Which region?'])
    assert.deepEqual(handledAsks(tsv, NOW).map(h => [h.what, h.why, h.sure, h.handledAt]), [['Merge it?', 'The pull request was merged', true, at(10)]])
  })

  test('that is only probably handled says so', () => {
    const tsv = asked + rows([10, 'likely', T, '', 'Merge it?', 'You replied in the thread'])
    assert.deepEqual(open(tsv), ['Which region?'])
    assert.equal(handledAsks(tsv, NOW)[0]!.sure, false)
  })

  test('comes back whole when the owner still needs it: same time, draft and buttons', () => {
    const before = inboxItems(asked).find(i => i.what === 'Merge it?')
    const tsv = asked + rows([10, 'settled', T, '', 'Merge it?', 'x'], [5, 'reopened', T, '', 'Merge it?'])
    assert.deepEqual(inboxItems(tsv).find(i => i.what === 'Merge it?'), before)
    assert.deepEqual(openWaiting(tsv).find(i => i.what === 'Merge it?')!.options, ['Yes', 'No'])
    assert.deepEqual(handledAsks(tsv, NOW), [])
  })

  test('is off both lists once it is answered, and off the handled list after three days', () => {
    const likely = asked + rows([10, 'likely', T, '', 'Merge it?', 'x'])
    assert.deepEqual(handledAsks(likely + rows([5, 'answered', T, '', '']), NOW), [])
    assert.deepEqual(handledAsks(likely, NOW + 4 * 86_400_000), [])
  })

  test('that Kage asks again is open again, and shows once', () => {
    const tsv = asked + rows([10, 'likely', T, '', 'Merge it?', 'x'], [5, 'open', T, 'l', 'Merge it?'])
    assert.equal(open(tsv).filter(w => w === 'Merge it?').length, 1)
    assert.deepEqual(handledAsks(tsv, NOW), [])
  })

  test('a standing permission never leaves the list without the owner', () => {
    const grant = rows([90, 'open', T, 'l', 'May Sam restart it?', 'restart', 'staging', 'U1', 'restart it'])
    assert.deepEqual(open(grant + rows([10, 'likely', T, '', 'May Sam restart it?', 'x'], [9, 'settled', T, '', 'May Sam restart it?', 'x'])), ['May Sam restart it?'])
  })

  test('does not stop Kage from asking there again, as an answer does', () => {
    const one = rows([90, 'open', T, 'l', 'Merge it?'])
    assert.equal(ownerMayBeAsked(one + rows([10, 'answered', T, '', '']), T, NOW), false)
    assert.equal(ownerMayBeAsked(one + rows([10, 'settled', T, '', 'Merge it?', 'x']), T, NOW), true)
  })
})

test("only the owner's message answers the owner's question, not a teammate's", () => {
  const tsv = rows([90, 'open', T, 'l', 'Merge it?']), meta = { channel: 'C0TEST1', thread_ts: '5.5' }
  assert.equal(answeredAsk({ meta, fromOwner: true }, tsv), T)
  assert.equal(answeredAsk({ meta, fromOwner: false }, tsv), undefined)
  assert.equal(answeredAsk({ meta, fromOwner: false, trusted: 'U1' }, tsv), undefined)
})

test('a pull request closes a question for sure only when the question was recorded as waiting on it', () => {
  const url = 'https://github.com/acme/shop/pull/12'
  const [waits, mentions, plain] = openWaiting(rows([9, 'open', T, 'l', 'Merge the fix?', '', '', '', '', '', '', '', '', url], [8, 'open', T, 'l', `Is ${url} safe to ship on Friday?`], [7, 'open', T, 'l', 'Which region?']))
  assert.deepEqual(pullNamed(waits!), { url, sure: true })
  assert.deepEqual(pullNamed(mentions!), { url, sure: false })
  assert.equal(pullNamed(plain!), undefined)
})
