import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chatPage, chatReader } from '../chat-page.ts'
import { linkToken, readToken } from '../owner-key.ts'

const said = (text: string) => JSON.stringify({ type: 'user', message: { content: text } }) + '\n'
const texts = (p: ReturnType<typeof chatPage>) => p.entries.map(e => 'text' in e ? e.text : '')
const none = (s: string) => s

test('a page from a cursor holds only the lines written after it, and a half-written line waits for the next page', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'kage-chat-')), 's.jsonl')
  writeFileSync(file, said('one') + said('two'))
  const first = chatPage(file, undefined, none)
  assert.deepEqual(texts(first), ['one', 'two'])
  appendFileSync(file, said('three') + '{"type":"user","mess')
  const second = chatPage(file, first.next, none)
  assert.deepEqual(texts(second), ['three'])
  assert.deepEqual(texts(chatPage(file, second.next, none)), [])
})

test('a first page reads only the newest part of a long transcript, and a cursor past the end starts over from there', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'kage-chat-')), 's.jsonl')
  writeFileSync(file, said('x'.repeat(2_000_000)) + said('newest'))
  assert.deepEqual(texts(chatPage(file, undefined, none)), ['newest'])
  assert.deepEqual(texts(chatPage(file, 10_000_000, none)), ['newest'])
  assert.deepEqual(texts(chatPage(join(file, 'missing'), undefined, none)), [])
})

test('a chat read through the hub hides the owner key, the tokens made from it and every saved secret, and an unknown chat is refused', () => {
  const project = mkdtempSync(join(tmpdir(), 'kage-chat-')), owner = 'b2'.repeat(32)
  const secrets = { slack: { bot: 'xyz-bot-secret-1', user: 'xyz-user-secret-2' }, waha: { WAHA_API_KEY: 'waha-secret-value-3' } }
  const leaks = [owner, readToken(owner), linkToken(owner, 'K'), ...Object.values(secrets).flatMap(Object.values)]
  writeFileSync(join(project, 's1.jsonl'), leaks.map(said).join(''))
  const read = chatReader({ project, idOf: k => k === 'K' ? 's1' : undefined, ownerKey: owner, secrets })
  const page = read('K')
  assert.ok('entries' in page && page.session === 's1' && page.entries.length === leaks.length)
  assert.ok(leaks.every(l => !JSON.stringify(page).includes(l)))
  assert.deepEqual(read('other'), { refused: 'no chat has that key' })
})
