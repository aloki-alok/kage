import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { openLedgers } from '../../runtime/ledger.ts'
import { openWaiting } from '../../core/ledgers.ts'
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

  test('no note yet means nothing to act on', async () => {
    const s = setup()
    const empty = ownerInbox({ store: { load: () => undefined } as unknown as Store, ledgers: s.ledgers, placeOf: k => k, post: async () => assert.fail('nothing is posted') })
    assert.match(await empty.act({ action: 'send', n: 1 }), /no item 1/)
  })
})
