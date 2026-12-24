import { test } from 'node:test'
import assert from 'node:assert/strict'
import { joinFacts, readFacts } from '../file-facts.ts'

test('file facts keep a size and a picture size, and drop anything malformed', () => {
  const read = readFacts({ 'shots/a.png': { size: 2048, width: 1280, height: 800 }, 'C0TEST1_1.1/F0TEST1-r.pdf': { size: 90_000 }, bad: { size: 'big' }, worse: null, odd: { size: 10, width: -4, height: 3 } })
  assert.deepEqual(read, { 'shots/a.png': { size: 2048, width: 1280, height: 800 }, 'C0TEST1_1.1/F0TEST1-r.pdf': { size: 90_000 }, odd: { size: 10 } })
  assert.deepEqual(readFacts('nope'), {})
  assert.deepEqual(readFacts(undefined), {})
})

test('pages joined together keep the facts of both', () => {
  assert.deepEqual(joinFacts({ a: { size: 1 } }, { b: { size: 2 } }), { a: { size: 1 }, b: { size: 2 } })
  assert.equal(joinFacts(undefined, undefined), undefined)
})

test('a chat page carries the facts the hub sent, and joining pages keeps them', async () => {
  const { joinPage, readChatPage } = await import('../chat.ts')
  const read = readChatPage(200, { session: 's1', next: 10, from: 0, entries: [], files: { 'shots/a.png': { size: 9, width: 2, height: 3 } } })
  assert.equal(read.kind, 'page')
  if (read.kind !== 'page') return
  assert.deepEqual(read.page.files, { 'shots/a.png': { size: 9, width: 2, height: 3 } })
  const more = readChatPage(200, { session: 's1', next: 20, from: 10, entries: [], files: { 'shots/b.png': { size: 4 } } })
  if (more.kind !== 'page') return assert.fail('second page unread')
  assert.deepEqual(joinPage(read.page, more.page)?.files, { 'shots/a.png': { size: 9, width: 2, height: 3 }, 'shots/b.png': { size: 4 } })
  assert.equal('files' in (readChatPage(200, { session: 's1', next: 1, from: 0, entries: [] }) as { page: object }).page, false)
})
