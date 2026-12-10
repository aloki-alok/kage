import { test } from 'node:test'
import assert from 'node:assert/strict'
import { manageAvailable, manageVerbs } from '../manage.ts'
import { MAIN_ROW, type SideRow } from '../sidebar.ts'

const chat: SideRow = { kind: 'chat', key: 'C1:1.1', title: 'Calls', mark: 'idle', meta: '', opens: ['C1:1.1'] }

test('a chat offers rename, pin, mute and archive, and a pinned or muted chat offers the way back', () => {
  assert.deepEqual(manageVerbs(chat, false), ['rename', 'pin', 'mute', 'archive'])
  assert.deepEqual(manageVerbs({ ...chat, pinned: true, muted: true }, false), ['rename', 'unpin', 'unmute', 'archive'])
})

test('an archived chat offers restore and delete, and the main chat offers nothing', () => {
  assert.deepEqual(manageVerbs(chat, true), ['restore', 'delete'])
  assert.deepEqual(manageVerbs(MAIN_ROW, false), [])
})

test('a kagelet offers archive, or restore once archived, and a job or connector offers nothing', () => {
  const kagelet: SideRow = { kind: 'kagelet', key: 'seo', title: 'seo', mark: 'sched', meta: '' }
  assert.deepEqual(manageVerbs(kagelet, false), ['archive'])
  assert.deepEqual(manageVerbs(kagelet, true), ['restore'])
  assert.deepEqual(manageVerbs({ ...kagelet, kind: 'job' }, false), [])
})

test('a hub that answers 404 to the thread action has no row actions, and any other answer keeps them', () => {
  assert.equal(manageAvailable(404), false)
  assert.equal(manageAvailable(200), true)
  assert.equal(manageAvailable(403), true)
})
