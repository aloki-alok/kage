import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { answeredAsk, expiredWaiting, openWaiting, ownerMayBeAsked, tsvRow } from '../ledgers.ts'
import { handledAsks } from '../handled.ts'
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

  test('is off both lists once it is answered, and off the handled list after three days, or two weeks when Kage was not sure', () => {
    const DAY = 86_400_000, likely = asked + rows([10, 'likely', T, '', 'Merge it?', 'x']), sure = asked + rows([10, 'settled', T, '', 'Merge it?', 'x'])
    assert.deepEqual(handledAsks(likely + rows([5, 'answered', T, '', '']), NOW), [])
    assert.deepEqual([handledAsks(sure, NOW + 4 * DAY).length, handledAsks(likely, NOW + 4 * DAY).length, handledAsks(likely, NOW + 15 * DAY).length], [0, 1, 0])
  })

  test('that the owner took back is waited on from then, so its age no longer drops it from the list', () => {
    const DAY = 86_400_000, old = rows([5 * 24 * 60, 'open', T, 'l', 'Merge it?'], [60, 'likely', T, '', 'Merge it?', 'x'])
    assert.equal(expiredWaiting(old + rows([30, 'reopened', T, '', 'Merge it?']), NOW, 3 * DAY).length, 0)
    assert.equal(expiredWaiting(rows([5 * 24 * 60, 'open', T, 'l', 'Merge it?']), NOW, 3 * DAY).length, 1)
  })

  test('leaves a permission with the same words on the list', () => {
    const both = rows([90, 'open', T, 'l', 'Restart it?', 'restart', 'staging', 'U1', 'restart it'], [80, 'open', T, 'l', 'Restart it?'], [10, 'likely', T, '', 'Restart it?', 'x'])
    assert.deepEqual(openWaiting(both).map(i => i.kind), ['restart'])
    assert.equal(handledAsks(both, NOW).length, 1)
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

  test('lets Kage ask there again after proof, but an answer that follows a guess still counts as the answer', () => {
    const one = rows([90, 'open', T, 'l', 'Merge it?']), meta = { channel: 'C0TEST1', thread_ts: '5.5' }, answer = rows([5, 'answered', T, '', ''])
    assert.equal(ownerMayBeAsked(one + answer, T, NOW), false)
    assert.equal(ownerMayBeAsked(one + rows([10, 'settled', T, '', 'Merge it?', 'x']) + answer, T, NOW), true)
    const guessed = one + rows([10, 'likely', T, '', 'Merge it?', 'x'])
    assert.equal(answeredAsk({ meta, fromOwner: true }, guessed, undefined, NOW), T)
    assert.equal(ownerMayBeAsked(guessed + answer, T, NOW), false)
    assert.equal(answeredAsk({ meta, fromOwner: true }, guessed, undefined, NOW + 15 * 86_400_000), undefined)
  })
})

test("only the owner's message answers the owner's question, not a teammate's", () => {
  const tsv = rows([90, 'open', T, 'l', 'Merge it?']), meta = { channel: 'C0TEST1', thread_ts: '5.5' }
  assert.equal(answeredAsk({ meta, fromOwner: true }, tsv), T)
  assert.equal(answeredAsk({ meta, fromOwner: false }, tsv), undefined)
  assert.equal(answeredAsk({ meta, fromOwner: false, trusted: 'U1' }, tsv), undefined)
})
