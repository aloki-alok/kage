import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newOrders, readOrder, withOrder } from '../app-orders.ts'

test('a bad order is refused with what it takes', () => {
  assert.match(String(readOrder({ do: 'open', page: 'secrets' })), /^open takes a chat key/)
  assert.equal(readOrder({ do: 'erase' }), 'that is not something the app window does')
  assert.match(String(readOrder({ do: 'speed', value: 9 })), /0\.8 to 1\.5/)
})

test('a later order replaces the same kind for the same chat', () => {
  let list = withOrder([], { do: 'unread', key: 'a' }, 1000)
  list = withOrder(list, { do: 'unread', key: 'b' }, 1000)
  list = withOrder(list, { do: 'unread', key: 'a' }, 1000)
  assert.deepEqual(list, [{ do: 'unread', key: 'b', id: 1001, at: 1000 }, { do: 'unread', key: 'a', id: 1002, at: 1000 }])
})

test('a chat no longer takes a color or an icon', () => {
  assert.equal(readOrder({ do: 'look', key: 'a', color: 'teal' }), 'that is not something the app window does')
})

test('a window runs each order once, and never opens a chat asked for a while ago', () => {
  const list = withOrder(withOrder([], { do: 'theme', value: 'dark' }, 1000), { do: 'open', key: 'a' }, 2000)
  assert.deepEqual(newOrders(list, 0, 3000).map(o => o.do), ['theme', 'open'])
  assert.deepEqual(newOrders(list, 1000, 3000).map(o => o.do), ['open'])
  assert.deepEqual(newOrders(list, 0, 60_000).map(o => o.do), ['theme'])
})
