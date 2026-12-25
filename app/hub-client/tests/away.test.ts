import { test } from 'node:test'
import assert from 'node:assert/strict'
import { awayItems, awayWindow, watchActivity } from '../away.ts'
import { MAIN_ROW, readSidebar, type SideRow, type Sidebar } from '../sidebar.ts'

const HOUR = 3_600_000, NOW = 1_800_000_000_000, SINCE = NOW - 8 * HOUR, WINDOW = { from: SINCE, to: NOW }
const empty: Sidebar = { pinned: MAIN_ROW, needs: [], handled: [], chats: [], known: [], jobs: [], kagelets: [], connectors: [], archived: [] }
const chat = (key: string, r: Partial<SideRow> = {}): SideRow => ({ kind: 'chat', key, title: key, mark: 'idle', meta: '', at: NOW - HOUR, replyAt: NOW - HOUR, ...r })
const withChats = (...rows: SideRow[]): Sidebar => ({ ...empty, chats: [{ title: 'Today', rows }] })
const items = (s: Sidebar, waiting: string[] = [], seen: Record<string, number> = {}) => awayItems(s, waiting, WINDOW, k => seen[k] ?? 0).map(i => [i.title, i.state])

test('being away starts after three hours and ends on return, and short breaks change nothing', () => {
  const kept = { from: SINCE, to: SINCE + 4 * HOUR }
  assert.equal(awayWindow(undefined, undefined, NOW), undefined)
  assert.equal(awayWindow(NOW - HOUR, undefined, NOW), undefined)
  assert.deepEqual(awayWindow(NOW - 4 * HOUR, undefined, NOW), { from: NOW - 4 * HOUR, to: NOW })
  assert.equal(awayWindow(NOW - HOUR, kept, NOW), kept)
  assert.deepEqual(awayWindow(NOW - 4 * HOUR, kept, NOW), { from: NOW - 4 * HOUR, to: NOW })
})

test('only input counts as being here, at most once a minute, so a window left open all night is away', () => {
  const doc = new EventTarget(), stamps: number[] = []
  let now = NOW
  const stop = watchActivity(doc, () => stamps.push(now), () => now)
  now += 8 * HOUR
  assert.deepEqual(stamps, [NOW])
  doc.dispatchEvent(new Event('pointermove'))
  now += 1_000
  doc.dispatchEvent(new Event('keydown'))
  now += 60_000
  doc.dispatchEvent(new Event('pointerdown'))
  stop()
  now += HOUR
  doc.dispatchEvent(new Event('keydown'))
  assert.deepEqual(stamps, [NOW, NOW + 8 * HOUR, NOW + 8 * HOUR + 61_000])
})

test('what happened after the owner came back is not listed', () => {
  const s = withChats(chat('while away', { replyAt: NOW - 3 * HOUR }), chat('after return', { replyAt: NOW + HOUR }), chat('broke later', { mark: 'failed', at: NOW + HOUR }))
  assert.deepEqual(items(s).map(([title]) => title), ['while away'])
})

test('a chat answered or failed while away is listed, failures first, then newest', () => {
  const s = withChats(chat('old', { replyAt: SINCE - 1, at: SINCE - 1 }), chat('answered', { replyAt: NOW - 3 * HOUR }), chat('later'), chat('broke', { mark: 'failed', at: NOW - 5 * HOUR }))
  assert.deepEqual(items(s), [['broke', 'Step failed'], ['later', 'Replied'], ['answered', 'Replied']])
})

test('what already needs you, is still working, or was read is not repeated', () => {
  const s = withChats(chat('asking'), chat('running', { mark: 'work' }), chat('parked', { mark: 'needs' }), chat('read'), chat('unread'))
  assert.deepEqual(items(s, ['asking'], { read: NOW }), [['unread', 'Replied']])
})

test('a job or an automation says only what its records say about its last run', () => {
  const answer = {
    rows: undefined,
    jobs: [
      { id: 'a', prompt: 'Morning report', key: 'dm', lastSuccess: new Date(NOW - HOUR).toISOString() },
      { id: 'b', prompt: 'Nightly sync', key: 'dm', lastSuccess: new Date(SINCE - HOUR).toISOString(), lastFailure: new Date(NOW - 2 * HOUR).toISOString() },
      { id: 'd', prompt: 'Slept through', key: 'dm', lastSuccess: new Date(SINCE - HOUR).toISOString(), lastFailure: new Date(NOW - 3 * HOUR).toISOString(), lastMissed: new Date(NOW - 3 * HOUR).toISOString() },
      { id: 'e', prompt: 'Missed, then broke', key: 'dm', lastFailure: new Date(NOW - 4 * HOUR).toISOString(), lastMissed: new Date(NOW - 5 * HOUR).toISOString() },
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
  assert.deepEqual(items(s), [['Nightly sync', 'Failed'], ['Slept through', 'Missed'], ['Missed, then broke', 'Failed'], ['Morning report', 'Ran'], ['watcher', 'Reported']])
})
