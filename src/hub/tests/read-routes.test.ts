import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readRoutesFor, webSearchFor } from '../read-routes.ts'

test('named database reads reach Slack threads and Mac chats, where the owner can be the one asking, and no other connector', () => {
  const config = { version: 1, dbRead: { routes: { prod: 'x' } } } as never
  assert.ok('dbRoutes' in readRoutesFor('C0TEST1:1.1', config))
  assert.ok('dbRoutes' in readRoutesFor('mac:m1', config))
  for (const key of ['wa:1', 'sms:1', 'mail:<a@b>', 'voice:1', 'gh:a/b/1']) assert.deepEqual(readRoutesFor(key, config), {}, key)
})

test('a session gets the fast web search only when the owner turned it on, and a call never does', () => {
  for (const key of ['C0TEST1:1.1', 'mac:m1', 'wa:1']) {
    assert.deepEqual(webSearchFor(key, {} as never), {}, key)
    assert.deepEqual(webSearchFor(key, { fastSearch: false } as never), {}, key)
    assert.ok('webSearch' in webSearchFor(key, { fastSearch: true } as never), key)
  }
  assert.equal((webSearchFor('C0TEST1:1.1', { fastSearch: true } as never) as { webSearch: unknown }).webSearch, (webSearchFor('mac:m1', { fastSearch: true } as never) as { webSearch: unknown }).webSearch, 'every session shares one search, so one failure spares them all')
  assert.deepEqual(webSearchFor('voice:1', { fastSearch: true } as never), {})
})
