import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newOrders, readOrder, withOrder } from '../app-orders.ts'

test('a bad order is refused with what it takes', () => {
  assert.match(String(readOrder({ do: 'look', key: 'a', color: 'plaid' })), /^color is auto or one of ember/)
  assert.match(String(readOrder({ do: 'open', page: 'secrets' })), /^open takes a chat key/)
  assert.equal(readOrder({ do: 'erase' }), 'that is not something the app window does')
  assert.match(String(readOrder({ do: 'speed', value: 9 })), /0\.8 to 1\.5/)
})

test('a later order replaces the same kind for the same chat, and a color keeps the icon picked before', () => {
  let list = withOrder([], { do: 'look', key: 'a', icon: 'rocket' }, 1000)
  list = withOrder(list, { do: 'look', key: 'b', color: 'teal' }, 1000)
  list = withOrder(list, { do: 'look', key: 'a', color: 'pink' }, 1000)
  assert.deepEqual(list, [{ do: 'look', key: 'b', color: 'teal', id: 1001, at: 1000 }, { do: 'look', key: 'a', icon: 'rocket', color: 'pink', id: 1002, at: 1000 }])
})

test('a window runs each order once, and never opens a chat asked for a while ago', () => {
  const list = withOrder(withOrder([], { do: 'theme', value: 'dark' }, 1000), { do: 'open', key: 'a' }, 2000)
  assert.deepEqual(newOrders(list, 0, 3000).map(o => o.do), ['theme', 'open'])
  assert.deepEqual(newOrders(list, 1000, 3000).map(o => o.do), ['open'])
  assert.deepEqual(newOrders(list, 0, 60_000).map(o => o.do), ['theme'])
})
