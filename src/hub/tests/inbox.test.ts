import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { openLedgers } from '../../runtime/ledger.ts'
import { openWaiting, ownerMayBeAsked } from '../../core/ledgers.ts'
import { inboxItems } from '../../core/inbox.ts'
import { ownerInbox } from '../inbox.ts'
import type { Store } from '../../runtime/store.ts'

function setup() {
  const ledgers = openLedgers(mkdtempSync(`${tmpdir()}/inbox-`), () => '2026-12-09T08:00:00.000Z')
  ledgers.add('waiting', ['open', 'C1:1.1', 'l1', 'Which region?'])
  ledgers.add('waiting', ['open', 'C1:2.2', 'l2', 'Sam asks to move the demo', '', '', '', '', 'Friday works if the build is green.'])
  ledgers.add('waiting', ['open', 'email:abc', '', 'Reply to the vendor', '', '', '', '', 'Thanks, we will sign next week.'])
  const kept = new Map<string, unknown>([['inbox', inboxItems(ledgers.text('waiting'))]])
  const posts: string[][] = []
  const inbox = ownerInbox({
    store: { load: (k: string) => kept.get(k) } as unknown as Store, ledgers, placeOf: k => `#${k}`,
    post: async (channel, thread_ts, text) => { posts.push([channel, thread_ts, text]) },
  })
  return { ledgers, posts, inbox }
}

describe('send and skip work the inbox the note showed', () => {
  test('send posts the draft in its own thread and closes the item', async () => {
    const s = setup()
    const order = inboxItems(s.ledgers.text('waiting')).map(i => i.thread)
    const n = order.indexOf('C1:2.2') + 1
    assert.match(await s.inbox.act({ action: 'send', n }), /^Posted the draft in #C1:2\.2\./)
    assert.deepEqual(s.posts, [['C1', '2.2', 'Friday works if the build is green.']])
    assert.ok(!openWaiting(s.ledgers.text('waiting')).some(i => i.thread === 'C1:2.2'))
    assert.ok(ownerMayBeAsked(s.ledgers.text('waiting'), 'C1:2.2', Date.parse('2026-12-09T09:00:00.000Z')), 'a sent draft is not the owner answering')
    assert.match(await s.inbox.act({ action: 'send', n }), /already answered/)
    assert.equal(s.posts.length, 1)
  })

  test('a post that fails puts the item back on the waiting list', async () => {
    const s = setup()
    const n = inboxItems(s.ledgers.text('waiting')).findIndex(i => i.thread === 'C1:2.2') + 1
    const failing = ownerInbox({ store: { load: () => inboxItems(s.ledgers.text('waiting')) } as unknown as Store, ledgers: s.ledgers, placeOf: k => k, post: async () => { throw new Error('not_in_channel') } })
    assert.match(await failing.act({ action: 'send', n }), /Not posted: not_in_channel/)
    assert.equal(openWaiting(s.ledgers.text('waiting')).find(i => i.thread === 'C1:2.2')?.draft, 'Friday works if the build is green.')
  })

  test('skip closes an item and posts nothing; a second send of it is refused', async () => {
    const s = setup()
    const n = inboxItems(s.ledgers.text('waiting')).findIndex(i => i.thread === 'C1:1.1') + 1
    assert.match(await s.inbox.act({ action: 'skip', n }), /^Dropped/)
    assert.deepEqual(s.posts, [])
    assert.match(await s.inbox.act({ action: 'skip', n }), /already answered/)
  })

  test('a draft for a thread that is not a Slack thread is never posted', async () => {
    const s = setup()
    const n = inboxItems(s.ledgers.text('waiting')).findIndex(i => i.thread === 'email:abc') + 1
    assert.match(await s.inbox.act({ action: 'send', n }), /not a Slack thread/)
    assert.deepEqual(s.posts, [])
    assert.ok(openWaiting(s.ledgers.text('waiting')).some(i => i.thread === 'email:abc'))
  })

  test('actOn sends and skips by thread and time, without the note list', async () => {
    const s = setup()
    const when = '2026-12-09T08:00:00.000Z'
    assert.deepEqual(await s.inbox.actOn({ thread: 'C1:1.1', when, action: 'send' }), { refused: 'This item has no draft. Answer it in its thread.' })
    const sent = await s.inbox.actOn({ thread: 'C1:2.2', when, action: 'send' })
    assert.match('text' in sent ? sent.text : '', /^Posted the draft in #C1:2\.2\./)
    assert.deepEqual(s.posts, [['C1', '2.2', 'Friday works if the build is green.']])
    assert.equal('refused' in await s.inbox.actOn({ thread: 'C1:2.2', when, action: 'send' }), true)
    const dropped = await s.inbox.actOn({ thread: 'C1:1.1', when, action: 'skip' })
    assert.match('text' in dropped ? dropped.text : '', /^Dropped #C1:1\.1\./)
    assert.equal(s.posts.length, 1)
  })

  test('skipping one wait in a thread leaves the other wait in the same thread sendable', async () => {
    const s = setup()
    s.ledgers.add('waiting', ['open', 'C1:2.2', 'l3', 'Ship Friday?', '', '', '', '', 'Friday works.'])
    const first = openWaiting(s.ledgers.text('waiting')).find(i => i.thread === 'C1:2.2')
    const skipped = await s.inbox.actOn({ thread: 'C1:2.2', when: first!.when, action: 'skip' })
    assert.match('text' in skipped ? skipped.text : '', /^Dropped/)
    const left = openWaiting(s.ledgers.text('waiting')).filter(i => i.thread === 'C1:2.2')
    assert.equal(left.length, 1)
    const sent = await s.inbox.actOn({ thread: 'C1:2.2', when: left[0]!.when, action: 'send' })
    assert.match('text' in sent ? sent.text : '', /^Posted/)
    assert.deepEqual(s.posts, [['C1', '2.2', 'Friday works.']])
  })

  test('no note yet means nothing to act on', async () => {
    const s = setup()
    const empty = ownerInbox({ store: { load: () => undefined } as unknown as Store, ledgers: s.ledgers, placeOf: k => k, post: async () => assert.fail('nothing is posted') })
    assert.match(await empty.act({ action: 'send', n: 1 }), /no item 1/)
  })
})
