import { test } from 'node:test'
import assert from 'node:assert/strict'
import { askedIn, advanceTo, doneWords, lostDrafts, requestOf, SEND, ALLOW, whereAsked } from '../answer-place.ts'
import type { Wait } from '../sidebar.ts'

const wait = (id: string, more: Partial<Wait> = {}): Wait => ({ id, kind: 'question', key: 'C0TEST1:1.1', headline: 'Merge it?', at: 0, ...more })
const card = wait('c1', { kind: 'card', card: { id: 'k1', key: 'C0TEST1:1.1', tool: 'Bash', preview: 'ls', at: 0, always: false, title: 'List files' } })

test('words that read like a button are sent as an answer', () => {
  for (const text of ['skip', SEND]) {
    const sent = requestOf(wait('q1', { draft: 'Yes.' }), { by: 'words', text })
    assert.deepEqual([sent.action, sent.fields.action, sent.fields.text], ['inbox', 'answer', text])
  }
})

test('dismiss, send draft, an option and a permission button each map to their own action', () => {
  assert.equal(requestOf(wait('q1'), { by: 'dismiss' }).fields.action, 'skip')
  assert.equal(requestOf(wait('q1', { draft: 'Yes.' }), { by: 'button', label: SEND }).fields.action, 'send')
  assert.equal(requestOf(wait('q1'), { by: 'button', label: SEND }).fields.action, 'answer')
  assert.deepEqual(requestOf(card, { by: 'button', label: ALLOW }), { action: 'verdict', fields: { id: 'k1', behavior: 'allow', always: false } })
})

test('a held answer shows what the hub said, not that it was answered', () => {
  const held = { held: true as const, text: 'This chat is open in your terminal. The answer waits.' }
  assert.equal(doneWords(wait('q1'), { by: 'button', label: 'Yes' }, held), held.text)
  assert.equal(doneWords(wait('q1'), { by: 'words', text: 'skip' }, {}), 'You answered “skip”')
  assert.equal(doneWords(wait('q1'), { by: 'dismiss' }, {}), 'Done elsewhere: Merge it?')
})

test('the next chat opens only when this one has nothing left', () => {
  const here = (w: Wait) => w.key === 'here'
  const waits = [wait('a', { key: 'here' }), wait('b', { key: 'there' }), wait('c', { key: 'here' })]
  assert.equal(advanceTo(waits, 'a', here), undefined)
  assert.equal(advanceTo(waits.slice(0, 2), 'a', here)?.id, 'b')
})

test('only a web link is offered, and only where the app cannot answer', () => {
  const elsewhere = { key: 'gh:acme/web#1' }
  assert.equal(whereAsked({ ...elsewhere, link: 'https://example.com/a' }), 'https://example.com/a')
  assert.equal(whereAsked({ ...elsewhere, link: 'javascript:alert(1)' }), undefined)
  assert.equal(whereAsked({ ...elsewhere, link: 'not a link' }), undefined)
  assert.equal(whereAsked({ key: 'C0TEST1:1.1', link: 'https://example.com/a' }), undefined)
})

test('typed text is kept in view when its card leaves this chat', () => {
  const shown = new Map([['q1', { question: 'Merge it?', chat: 'chat:a' }], ['q2', { question: 'Deploy?', chat: 'chat:a' }], ['q3', { question: 'Other?', chat: 'chat:b' }]])
  const text = (id: string) => ({ q1: 'after lunch', q2: '  ', q3: 'no' })[id] ?? ''
  assert.deepEqual(lostDrafts(shown, 'chat:a', new Set(), text), [{ id: 'q1', question: 'Merge it?', text: 'after lunch' }])
  assert.deepEqual(lostDrafts(shown, 'chat:a', new Set(['q1']), text), [])
})

test('under a question stands its chat, or the place when the chat is named after the question', () => {
  assert.equal(askedIn('Refund it?', 'Refund came back twice', '#support'), 'Refund came back twice')
  assert.equal(askedIn('Which day?', 'Which day?', '#sales'), '#sales')
  assert.equal(askedIn('Which day?', undefined, '#sales'), '#sales')
  assert.equal(askedIn('Which day?', 'Which day?', 'Which day?'), undefined)
})
