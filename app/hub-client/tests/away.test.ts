import { test } from 'node:test'
import assert from 'node:assert/strict'
import { awayItems, awaySince } from '../away.ts'
import { MAIN_ROW, readSidebar, type SideRow, type Sidebar } from '../sidebar.ts'

const HOUR = 3_600_000, NOW = 1_800_000_000_000, SINCE = NOW - 8 * HOUR
const empty: Sidebar = { pinned: MAIN_ROW, needs: [], handled: [], chats: [], known: [], jobs: [], kagelets: [], connectors: [], archived: [] }
const chat = (key: string, r: Partial<SideRow> = {}): SideRow => ({ kind: 'chat', key, title: key, mark: 'idle', meta: '', at: NOW - HOUR, replyAt: NOW - HOUR, ...r })
const withChats = (...rows: SideRow[]): Sidebar => ({ ...empty, chats: [{ title: 'Today', rows }] })
const items = (s: Sidebar, waiting: string[] = [], seen: Record<string, number> = {}) => awayItems(s, waiting, SINCE, k => seen[k] ?? 0).map(i => [i.title, i.state])

test('being away starts after three hours, keeps the first moment, and short breaks change nothing', () => {
  assert.equal(awaySince(undefined, undefined, NOW), undefined)
  assert.equal(awaySince(NOW - HOUR, undefined, NOW), undefined)
  assert.equal(awaySince(NOW - 4 * HOUR, undefined, NOW), NOW - 4 * HOUR)
  assert.equal(awaySince(NOW - HOUR, SINCE, NOW), SINCE)
  assert.equal(awaySince(NOW - 4 * HOUR, SINCE, NOW), SINCE)
})

test('a chat answered or failed while away is listed, failures first, then newest', () => {
  const s = withChats(chat('old', { replyAt: SINCE - 1, at: SINCE - 1 }), chat('answered', { replyAt: NOW - 3 * HOUR }), chat('later'), chat('broke', { mark: 'failed', at: NOW - 5 * HOUR }))
  assert.deepEqual(items(s), [['broke', 'Failed'], ['later', 'Done'], ['answered', 'Done']])
})

test('what already needs you, is still working, or was read is not repeated', () => {
  const s = withChats(chat('asking'), chat('running', { mark: 'work' }), chat('parked', { mark: 'needs' }), chat('read'), chat('unread'))
  assert.deepEqual(items(s, ['asking'], { read: NOW }), [['unread', 'Done']])
})

test('a job or an automation says done or failed by when its last run ended', () => {
  const answer = {
    rows: undefined,
    jobs: [
      { id: 'a', prompt: 'Morning report', key: 'dm', lastSuccess: new Date(NOW - HOUR).toISOString() },
      { id: 'b', prompt: 'Nightly sync', key: 'dm', lastSuccess: new Date(SINCE - HOUR).toISOString(), lastFailure: new Date(NOW - 2 * HOUR).toISOString() },
      { id: 'c', prompt: 'Weekly tidy', key: 'dm', lastSuccess: new Date(SINCE - HOUR).toISOString() },
    ],
    kagelets: [
      { name: 'watcher', state: 'runs', result: { at: NOW - HOUR, summary: 'all quiet' } },
      { name: 'asker', state: 'runs', result: { at: NOW - HOUR, summary: 's', needs: 'a yes' } },
    ],
    archivedKagelets: [],
    type: 'jobs',
  }
  const s = readSidebar(empty, answer, NOW)
  assert.deepEqual(items(s), [['Nightly sync', 'Failed'], ['Morning report', 'Done'], ['watcher', 'Done']])
})
