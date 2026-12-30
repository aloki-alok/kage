import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lostMessages } from '../lost-runs.ts'
import { openStore } from '../store.ts'

const AT = Date.UTC(2026, 0, 2, 10, 0)

function world(store = openStore(':memory:'), say?: (text: string) => void) {
  const told: string[] = [], timers: (() => void)[] = []
  const lost = lostMessages({ store, say: say ?? (t => told.push(t)), soon: fn => { timers.push(fn) } })
  const overdue = (since: number, keep: string[]) => { store.unhandled(since, keep, lost.failed); timers.splice(0).forEach(run => run()) }
  return { store, told, timers, lost, overdue }
}
const slack = (ts: string) => `slack:C0TEST1:${ts}`

test('messages older than the replay window are named in one notice by chat and time, and said once', () => {
  const w = world()
  w.store.take(slack('1.000100'), 'slack', '{}', AT)
  w.store.take(slack('2.000200'), 'slack', '{}', AT)
  w.store.take(slack('3.000300'), 'slack', '{}', AT + 60_000)
  w.overdue(AT + 1000, [])
  w.overdue(AT + 1000, [])
  assert.equal(w.told.length, 1)
  assert.match(w.told[0]!, /did not act on 2 messages/)
  assert.match(w.told[0]!, /• Slack, <#C0TEST1>, heard 2026-01-02 10:00 UTC\n• Slack, <#C0TEST1>, heard 2026-01-02 10:00 UTC/)
  assert.deepEqual([w.store.raw(slack('1.000100')), !!w.store.raw(slack('3.000300'))], [undefined, true])
})

test('a message held for a limit, one still open and one handled are not called lost', () => {
  const w = world()
  for (const ts of ['1.0', '2.0', '3.0']) w.store.take(slack(ts), 'slack', '{}', AT)
  w.store.hold(slack('1.0'), AT + 3600_000)
  w.store.handled(slack('3.0'))
  w.overdue(AT + 1000, [slack('2.0')])
  assert.deepEqual(w.told, [])
})

test('handlers that throw are told together a moment later, by kind and time, with no phone number', () => {
  const w = world()
  w.store.take('github:abc', 'github', JSON.stringify({ type: 'issue_comment', body: JSON.stringify({ comment: { html_url: 'https://github.com/acme/site/issues/1#c2' } }) }), AT)
  w.store.take('sms:SM1', 'sms', JSON.stringify({ kind: 'inbound', from: '+15550100' }), AT)
  w.lost.failed('github:abc')
  w.lost.failed('sms:SM1')
  w.lost.failed('sms:SM1')
  assert.deepEqual([w.told, w.timers.length], [[], 1])
  w.timers[0]!()
  assert.equal(w.told.length, 1)
  assert.match(w.told[0]!, /did not act on 2 messages/)
  assert.match(w.told[0]!, /• github, heard 2026-01-02 10:00 UTC\n• sms, heard /)
  assert.doesNotMatch(w.told[0]!, /15550100/)
})

test('a direct message is named as one', () => {
  const w = world()
  w.store.take('slack:D0TEST1:1.0', 'slack', '{}', AT)
  w.overdue(AT + 1000, [])
  assert.match(w.told[0]!, /• Slack, a direct message, heard /)
})

test('a stop before the notice was said keeps the list, and the next start says it once', () => {
  const first = world(openStore(':memory:'), () => { throw new Error('stopped') })
  first.store.take(slack('1.000100'), 'slack', '{}', AT)
  assert.throws(() => first.overdue(AT + 1000, []), /stopped/)
  const second = world(first.store)
  second.overdue(AT + 1000, [])
  second.overdue(AT + 1000, [])
  assert.equal(second.told.length, 1)
  assert.match(second.told[0]!, /<#C0TEST1>/)
})
