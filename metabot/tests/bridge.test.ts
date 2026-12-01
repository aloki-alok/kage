import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { answerWaiting, handle, holdLate, waitingChats, type Deps } from '../reply.ts'
import { openStore } from '../store.ts'
import type { GraphRequest } from '../graph.ts'
import type { MetaEvent } from '../meta.ts'

const NOW = Date.parse('2026-12-02T12:00:00Z')
const KEY = 'messenger:P1:U1'
const pack = { facts: 'Plans start at $10 a month.', links: ['https://www.acme-shop.com/pricing'] }
let n = 0
const msg = (text = 'price?'): MetaEvent => ({ kind: 'message', channel: 'messenger', pageId: 'P1', user: 'U1', id: `b${++n}`, text, at: NOW })
const echo = (): MetaEvent => ({ kind: 'echo', channel: 'messenger', pageId: 'P1', user: 'U1', id: `e${++n}`, appId: 'INBOX', at: NOW })
const good = { reply: 'Plans start at $10: https://www.acme-shop.com/pricing', label: 'self_serve', lead: {} }

function rig() {
  const sent: GraphRequest[] = [], modelCalls: number[] = [], missed: string[] = []
  let clock = NOW
  const d: Deps = {
    store: openStore(':memory:'), now: () => clock,
    settings: { brand: 'Acme', mode: 'live', ourAppId: 'APP', team: [], limits: { repliesPerLeadPerDay: 5, humanQuietHours: 72 }, maxChars: 600, historyLines: 20, publicCommentLine: '', fallbackReply: 'Thanks! The team will reply here shortly.', writer: 'kage', holdMinutes: 5 },
    read: () => ({ job: 'Be kind.', pack }),
    model: async () => { modelCalls.push(1); return '' },
    send: async r => { sent.push(r) },
    missed: q => { missed.push(q) },
  }
  return { d, sent, modelCalls, missed, tick: (ms: number) => { clock += ms } }
}
const texts = (sent: GraphRequest[]) => sent.map(r => (r.body.message as { text: string }).text)

describe('kage writes the replies', () => {
  test('a lead message waits for Kage and never calls the model', async () => {
    const { d, sent, modelCalls } = rig()
    assert.equal(await handle(msg('hi'), d), 'waiting')
    assert.equal(sent.length + modelCalls.length, 0)
    const [chat] = waitingChats(d).chats
    assert.equal(chat?.thread, KEY)
    assert.deepEqual(chat?.lines.map(l => l.text), ['hi'])
  })

  test("Kage's answer goes out through the same checks, once", async () => {
    const { d, sent } = rig()
    await handle(msg('price?'), d)
    assert.equal(await answerWaiting(d, KEY, good), 'sent')
    assert.deepEqual(texts(sent), [good.reply])
    assert.equal(waitingChats(d).chats.length, 0)
    assert.equal(await answerWaiting(d, KEY, good), 'not_waiting')
    assert.equal(sent.length, 1)
  })

  test('an answer that fails the check is refused with the reason, and the chat keeps waiting', async () => {
    const { d, sent } = rig()
    await handle(msg(), d)
    assert.match(await answerWaiting(d, KEY, { ...good, reply: 'Pay at https://evil.example' }), /^held_check: link not in the pack/)
    assert.equal(sent.length, 0)
    assert.equal(waitingChats(d).chats.length, 1)
  })

  test('if a person answers in the inbox first, the answer is dropped', async () => {
    const { d, sent, tick } = rig()
    await handle(msg(), d)
    tick(1_000)
    await handle(echo(), d)
    assert.equal(await answerWaiting(d, KEY, good), 'human_took_over')
    assert.equal(sent.length, 0)
    assert.equal(waitingChats(d).chats.length, 0)
  })

  test('a chat Kage has not answered in holdMinutes gets the holding line once, and the answer still goes out after', async () => {
    const { d, sent, tick } = rig()
    await handle(msg(), d)
    tick(4 * 60_000)
    await holdLate(d)
    assert.equal(sent.length, 0)
    tick(2 * 60_000)
    await holdLate(d)
    await holdLate(d)
    assert.deepEqual(texts(sent), ['Thanks! The team will reply here shortly.'])
    assert.equal(await answerWaiting(d, KEY, good), 'sent')
    assert.equal(sent.length, 2)
  })

  test('a newer message in a waiting chat keeps its place in line and joins the lines', async () => {
    const { d, tick } = rig()
    await handle(msg('first'), d)
    tick(60_000)
    await handle(msg('second'), d)
    const chats = waitingChats(d).chats
    assert.equal(chats.length, 1)
    assert.equal(chats[0]?.since, NOW)
    assert.deepEqual(chats[0]?.lines.map(l => l.text), ['first', 'second'])
  })

  test('a reply goes under the newest comment of a waiting thread, and a missed question is kept', async () => {
    const { d, sent, missed } = rig()
    const comment = (id: string): MetaEvent => ({ kind: 'comment', channel: 'facebook_comment', pageId: 'P1', user: 'U1', id, postId: 'POST', text: id, at: NOW })
    await handle(comment('c-old'), d)
    await handle(comment('c-new'), d)
    assert.equal(await answerWaiting(d, 'facebook_comment:P1:U1', { ...good, missed: 'Do you support Tamil?' }), 'sent')
    assert.deepEqual(sent[0]?.body.recipient, { comment_id: 'c-new' })
    assert.deepEqual(missed, ['Do you support Tamil?'])
  })

  test('a failed send keeps the chat waiting, and never over a newer message', async () => {
    const { d, sent, tick } = rig()
    const comment = (id: string): MetaEvent => ({ kind: 'comment', channel: 'facebook_comment', pageId: 'P1', user: 'U1', id, postId: 'POST', text: id, at: NOW })
    const thread = 'facebook_comment:P1:U1'
    await handle(comment('c-old'), d)
    const send = d.send
    d.send = async () => { tick(1_000); await handle(comment('c-new'), d); throw new Error('meta down') }
    assert.equal(await answerWaiting(d, thread, good), 'failed_send')
    assert.equal(waitingChats(d).chats.length, 1)
    d.send = send
    assert.equal(await answerWaiting(d, thread, good), 'sent')
    assert.deepEqual(sent.map(r => r.body.recipient), [{ comment_id: 'c-new' }])
  })

  test('no holding line goes to a chat Kage answered while other holding lines were going out', async () => {
    const { d, sent, tick } = rig()
    await handle({ ...msg('a'), user: 'U2' }, d)
    await handle(msg('b'), d)
    tick(6 * 60_000)
    const send = d.send
    d.send = async r => { await send(r); if ((r.body.recipient as { id: string }).id === 'U2') await answerWaiting(d, KEY, good) }
    await holdLate(d)
    assert.deepEqual(sent.map(r => `${(r.body.recipient as { id: string }).id}:${(r.body.message as { text: string }).text}`), ['U2:Thanks! The team will reply here shortly.', `U1:${good.reply}`])
  })

  test('a chat Kage never answered is dropped after 24 hours, when Meta no longer lets us reply', async () => {
    const { d, tick } = rig()
    await handle(msg(), d)
    tick(24 * 3_600_000)
    await holdLate(d)
    assert.equal(waitingChats(d).chats.length, 0)
  })
})

