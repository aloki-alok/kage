import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readRoutesFor } from '../read-routes.ts'

test('named database reads reach Slack threads and Mac chats, where the owner can be the one asking, and no other connector', () => {
  const config = { version: 1, dbRead: { routes: { prod: 'x' } } } as never
  assert.ok('dbRoutes' in readRoutesFor('C0TEST1:1.1', config))
  assert.ok('dbRoutes' in readRoutesFor('mac:m1', config))
  for (const key of ['wa:1', 'sms:1', 'mail:<a@b>', 'voice:1', 'gh:a/b/1']) assert.deepEqual(readRoutesFor(key, config), {}, key)
})
