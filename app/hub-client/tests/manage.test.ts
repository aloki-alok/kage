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

test('a kagelet offers pause and archive, or resume and archive when paused, and restore once archived', () => {
  const brief = { kind: 'kagelet' as const, name: 'seo', state: 'runs', tools: [] as string[], costToday: 0, avg7: 0 }
  const kagelet: SideRow = { kind: 'kagelet', key: 'seo', title: 'seo', mark: 'sched', meta: '', info: brief }
  assert.deepEqual(manageVerbs(kagelet, false), ['pause', 'archive'])
  assert.deepEqual(manageVerbs({ ...kagelet, info: { ...brief, state: 'paused' } }, false), ['resume', 'archive'])
  assert.deepEqual(manageVerbs(kagelet, true), ['restore'])
  const jobInfo = { kind: 'job' as const, id: 'j1', place: '#ops', when: 'daily', blocked: [] as string[], prompt: 'Digest', paused: false }
  const job: SideRow = { kind: 'job', key: 'j1', title: 'Digest', mark: 'sched', meta: '', info: jobInfo }
  assert.deepEqual(manageVerbs(job, false), ['run', 'pause'])
  assert.deepEqual(manageVerbs({ ...job, info: { ...jobInfo, paused: true } }, false), ['resume'])
  assert.deepEqual(manageVerbs({ ...kagelet, kind: 'connector' }, false), [])
})

test('a hub that answers 404 to the thread action has no row actions, and any other answer keeps them', () => {
  assert.equal(manageAvailable(404), false)
  assert.equal(manageAvailable(200), true)
  assert.equal(manageAvailable(403), true)
})
