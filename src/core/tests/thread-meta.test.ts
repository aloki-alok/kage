import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changeThreadMeta, type ThreadMetaTable } from '../thread-meta.ts'

const ok = (r: ReturnType<typeof changeThreadMeta>) => { assert.ok('table' in r, JSON.stringify(r)); return r }

test('rename keeps one clean line as the title and refuses an empty or long one', () => {
  assert.deepEqual(ok(changeThreadMeta({}, 'C1:1.1', 'rename', { title: '  Ship   the\nbeta ', now: 5 })).table, { 'C1:1.1': { title: 'Ship the beta' } })
  assert.ok('refused' in changeThreadMeta({}, 'C1:1.1', 'rename', { title: '   ', now: 5 }))
  assert.ok('refused' in changeThreadMeta({}, 'C1:1.1', 'rename', { now: 5 }))
  assert.ok('refused' in changeThreadMeta({}, 'C1:1.1', 'rename', { title: 'x'.repeat(81), now: 5 }))
})

test('pin, mute and their opposites flip one flag and drop an entry that ends up empty', () => {
  let t: ThreadMetaTable = ok(changeThreadMeta({}, 'k', 'pin', { now: 1 })).table
  t = ok(changeThreadMeta(t, 'k', 'mute', { now: 1 })).table
  assert.deepEqual(t, { k: { pinned: true, muted: true } })
  t = ok(changeThreadMeta(t, 'k', 'unpin', { now: 1 })).table
  assert.deepEqual(t, { k: { muted: true } })
  assert.deepEqual(ok(changeThreadMeta(t, 'k', 'unmute', { now: 1 })).table, {})
})

test('archive stamps the time, repeats are harmless, and restore clears it but keeps the title', () => {
  const a = ok(changeThreadMeta({ k: { title: 'Beta' } }, 'k', 'archive', { now: 42 }))
  assert.deepEqual(a.table, { k: { title: 'Beta', archived: 42 } })
  assert.deepEqual(ok(changeThreadMeta(a.table, 'k', 'archive', { now: 99 })).table, a.table)
  assert.deepEqual(ok(changeThreadMeta(a.table, 'k', 'restore', { now: 99 })).table, { k: { title: 'Beta' } })
})

test('the main chat is never archived or deleted', () => {
  assert.deepEqual(changeThreadMeta({}, 'dm', 'archive', { now: 1 }), { refused: 'the main chat cannot be archived' })
  assert.deepEqual(changeThreadMeta({ dm: { archived: 1 } }, 'dm', 'delete', { now: 1 }), { refused: 'the main chat cannot be deleted' })
  assert.ok('table' in changeThreadMeta({}, 'dm', 'pin', { now: 1 }))
})

test('every owner home is the main chat: the Slack DM, an agent DM, the owner WhatsApp chat, and their lanes', () => {
  for (const key of ['dm', 'dm#side-job-ab12', 'agent/dm', 'wa:15550001@c.us']) {
    assert.deepEqual(changeThreadMeta({}, key, 'archive', { now: 1, ownerChat: '15550001@c.us' }), { refused: 'the main chat cannot be archived' }, key)
    assert.deepEqual(changeThreadMeta({ [key]: { archived: 1 } }, key, 'delete', { now: 1, ownerChat: '15550001@c.us' }), { refused: 'the main chat cannot be deleted' }, key)
  }
  assert.ok('table' in changeThreadMeta({}, 'wa:15550002@c.us', 'archive', { now: 1, ownerChat: '15550001@c.us' }))
  assert.ok('table' in changeThreadMeta({}, 'wa:15550001@c.us', 'archive', { now: 1 }))
})

test('delete for good works only on an archived thread and asks the runtime to forget it', () => {
  assert.deepEqual(changeThreadMeta({ k: { title: 'Beta' } }, 'k', 'delete', { now: 1 }), { refused: 'archive it first: only an archived thread is deleted for good' })
  const d = ok(changeThreadMeta({ k: { archived: 3 }, j: { pinned: true } }, 'k', 'delete', { now: 4 }))
  assert.deepEqual(d.table, { j: { pinned: true } })
  assert.equal(d.forget, true)
})
