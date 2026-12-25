import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findMessage, foundFor, readFound } from '../search.ts'
import type { ChatItem } from '../chat.ts'

const items: ChatItem[] = [
  { kind: 'asked', key: 'asked-200', at: 200, text: 'why' },
  { kind: 'work', key: 'work-210', at: 210, summary: 'Read 1 file', state: 'done', steps: [] },
  { kind: 'sent', key: 'sent-f', name: 'a.csv' },
  { kind: 'reply', key: 'reply-300', at: 300, text: 'because' },
]
const log = (from: number, at = [200, 300], prev?: string) => ({ session: 's', from, ...(prev && { prev }), entries: at.map(t => ({ at: t })) })

test('a message already loaded is found by its time', () => {
  assert.deepEqual(findMessage(items, log(0), 300, 's'), { kind: 'found', key: 'reply-300' })
})

test('a message older than what is loaded asks for the page before, or the session before', () => {
  assert.deepEqual(findMessage(items, log(5000), 100, 's'), { kind: 'earlier' })
  assert.deepEqual(findMessage(items, log(0, [200, 300], 'old'), 100, 's'), { kind: 'earlier' })
  assert.deepEqual(findMessage(items, log(0), 100, 's'), { kind: 'missing' })
})

test('a message newer than what is loaded, or nothing loaded yet, waits', () => {
  assert.deepEqual(findMessage(items, log(0), 900, 's'), { kind: 'wait' })
  assert.deepEqual(findMessage([], undefined, 100, 's'), { kind: 'wait' })
})

test('a message the chat folded into something else lands on what stands at that moment', () => {
  assert.deepEqual(findMessage(items, log(0), 250, 's'), { kind: 'found', key: 'work-210' })
})

test('an answer to a search is read hit by hit, and anything else says why there is none', () => {
  const hit = { key: 'mac:a', session: 's', at: 1, from: 'you', text: 'x' }
  assert.deepEqual(readFound({ status: 200, body: { type: 'search', hits: [hit, { key: 3 }], more: true } }), { kind: 'found', hits: [hit], more: true, partial: false })
  assert.equal(readFound({ status: 'closed' }).kind, 'failed')
  assert.equal(readFound({ status: 503, body: {} }).kind, 'failed')
  assert.equal(readFound({ status: 200, body: { refused: 'this hub cannot search' } }).kind, 'failed')
})

test('a message from a session that is not loaded is fetched, never marked on a neighbour', () => {
  assert.deepEqual(findMessage(items, log(0, [200, 300], 'old'), 250, 'old'), { kind: 'earlier' })
  assert.deepEqual(findMessage(items, log(0), 250, 'gone'), { kind: 'missing' })
  assert.deepEqual(findMessage(items, { ...log(0), walked: ['older'] }, 250, 'older'), { kind: 'found', key: 'work-210' })
})

test('while a new search is on its way, the old matches are gone, so Enter cannot open one', () => {
  const found = readFound({ status: 200, body: { hits: [] } })
  assert.equal(foundFor({ of: 'wal', found }, 'wal'), found)
  assert.equal(foundFor({ of: 'wal', found }, 'walnut'), undefined)
  assert.equal(foundFor({ of: 'wal', found }, ''), undefined)
  assert.equal(foundFor(undefined, 'wal'), undefined)
})
