import { test } from 'node:test'
import assert from 'node:assert/strict'
import { filterCommands, groupCommands, moveActive } from '../command-filter.ts'

const items = Array.from({ length: 200 }, (_, i) => ({ id: `c${i}`, group: i % 2 ? 'Chats' : 'Automations', label: `Item ${i}`, hint: i === 150 ? 'In #support' : undefined }))

test('the filter looks at every item, so the 151st is found by its hint', () => {
  assert.deepEqual(filterCommands(items, 'support').map(i => i.id), ['c150'])
})

test('every word must match, in any order, ignoring case', () => {
  assert.deepEqual(filterCommands(items, 'CHATS 199').map(i => i.id), ['c199'])
  assert.equal(filterCommands(items, 'nothing here').length, 0)
})

test('an empty query keeps every item', () => {
  assert.equal(filterCommands(items, '  ').length, 200)
})

test('groups keep the order they first appear in', () => {
  assert.deepEqual(groupCommands(items.slice(0, 4)).map(g => [g.group, g.items.length]), [['Automations', 2], ['Chats', 2]])
})

test('arrow keys wrap around and an empty list stays at zero', () => {
  assert.equal(moveActive(0, 3, 'ArrowUp'), 2)
  assert.equal(moveActive(2, 3, 'ArrowDown'), 0)
  assert.equal(moveActive(1, 3, 'Home'), 0)
  assert.equal(moveActive(1, 3, 'End'), 2)
  assert.equal(moveActive(0, 0, 'ArrowDown'), 0)
})
