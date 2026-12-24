import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openStore } from '../store.ts'
import { threadMeta } from '../thread-meta.ts'

const make = () => {
  const store = openStore(':memory:')
  const meta = threadMeta({ store, ledgers: { text: () => '', add: () => {} }, known: () => true, end: () => {}, erase: () => {}, live: () => false, kageletsAt: () => [], ownerChat: () => undefined })
  return { store, meta }
}

test('a new message in an archived thread, or in one of its lanes, restores it and keeps its title', () => {
  const { store, meta } = make()
  store.save('thread-meta', { 'C1:1.1': { title: 'Beta', archived: 5 }, 'C1:2.2': { archived: 6 } })
  meta.reopen('C1:1.1#side-job-ab12')
  assert.deepEqual(meta.table(), { 'C1:1.1': { title: 'Beta' }, 'C1:2.2': { archived: 6 } })
  meta.reopen('C1:2.2')
  assert.deepEqual(meta.table(), { 'C1:1.1': { title: 'Beta' } })
  meta.reopen('C1:1.1')
  assert.deepEqual(meta.table(), { 'C1:1.1': { title: 'Beta' } })
})
