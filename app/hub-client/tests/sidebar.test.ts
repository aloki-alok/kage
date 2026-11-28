import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAIN_ROW, readSidebar, type Sidebar } from '../sidebar.ts'

const NOW = new Date(2026, 10, 29, 15, 0).getTime()
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
const empty: Sidebar = { pinned: MAIN_ROW, needs: [], chats: [], jobs: [], kagelets: [], connectors: [] }

test('chats group as Today, This week and Older, newest first, each row with its source and state', () => {
  const rows = [
    { key: 'C0TEST1:2.2', place: '#ops', connector: 'slack', state: 'working', lastSeen: NOW - 5 * MIN },
    { key: 'wa:1', place: 'Asha', connector: 'whatsapp', state: 'asking', lastSeen: NOW - 2 * HOUR },
    { key: 'mail:1', place: 'Invoice', connector: 'email', state: 'closed', lastSeen: NOW - 3 * DAY },
    { key: 'voice:1', place: 'Call', connector: 'voice', state: 'quiet', lastSeen: NOW - 40 * DAY },
    { key: 'bad', place: 7 },
  ]
  const { chats } = readSidebar(empty, { type: 'threads', rows }, NOW)
  assert.deepEqual(chats.map(g => [g.title, g.rows.map(r => r.key)]), [['Today', ['C0TEST1:2.2', 'wa:1']], ['This week', ['mail:1']], ['Older', ['voice:1']]])
  assert.deepEqual(chats[0]!.rows[0], { key: 'C0TEST1:2.2', title: '#ops', mark: 'work', meta: 'Slack · 5m', opens: ['C0TEST1:2.2'] })
  assert.deepEqual(chats[0]!.rows[1], { key: 'wa:1', title: 'Asha', mark: 'needs', meta: 'WhatsApp · 2h', opens: ['wa:1'] })
})

test('each chat state gets the mark the design gives it', () => {
  const marks = ['asking', 'working', 'starting', 'watching', 'queued', 'held', 'quiet', 'closed'].map(state =>
    readSidebar(empty, { type: 'threads', rows: [{ key: state, place: state, connector: 'slack', state, lastSeen: NOW }] }, NOW).chats[0]!.rows[0]!.mark)
  assert.deepEqual(marks, ['needs', 'work', 'work', 'watch', 'idle', 'idle', 'idle', 'idle'])
})

test('Needs you lists what waits on the owner, newest first', () => {
  const rows = [
    { when: new Date(NOW - 3 * HOUR).toISOString(), place: '#ops', thread: 'C0TEST1:1.1', what: 'Retry 1,204 calls?', link: '' },
    { when: new Date(NOW - 30_000).toISOString(), place: 'DM with Kage', thread: 'dm', what: 'Approve the deploy?', link: '' },
  ]
  const { needs } = readSidebar(empty, { type: 'waiting', rows }, NOW)
  assert.deepEqual(needs, [{ key: 'dm', title: 'Approve the deploy?', mark: 'needs', meta: 'now', opens: ['dm'] }, { key: 'C0TEST1:1.1', title: 'Retry 1,204 calls?', mark: 'needs', meta: '3h', opens: ['C0TEST1:1.1'] }])
})

test('a job is a watch when a trigger wakes it, a schedule otherwise, and idle when paused', () => {
  const rows = [
    { id: 'j1', paused: false, place: '#ops', trigger: 'a message in #alerts', when: 'live', prompt: 'Watch deploy alerts' },
    { id: 'j2', paused: false, place: 'DM with Kage', trigger: null, when: 'every day at 08:30', prompt: 'Morning digest' },
    { id: 'j3', paused: true, place: '#ops', trigger: null, when: 'paused', prompt: 'Cost check' },
  ]
  const { jobs } = readSidebar(empty, { type: 'jobs', jobs: rows, kagelets: [] }, NOW)
  assert.deepEqual(jobs.map(j => [j.title, j.mark, j.meta]), [['Watch deploy alerts', 'watch', 'live'], ['Morning digest', 'sched', 'every day at 08:30'], ['Cost check', 'idle', 'paused']])
})

test('a kagelet that needs the owner says so, a broken or paused one is idle, and a running one shows its last run', () => {
  const kagelets = [
    { name: 'cost-watch', state: 'runs', tools: [], costToday: 0, avg7: 0, lastRun: NOW - 2 * HOUR, result: { at: NOW, summary: 's', needs: 'raise the cap?' } },
    { name: 'release-notes', state: 'runs', tools: [], costToday: 0, avg7: 0, lastRun: NOW - 10 * MIN, cron: '0 9 * * 5' },
    { name: 'inbox', state: 'paused', tools: [], costToday: 0, avg7: 0 },
    { name: 'broken-one', state: 'broken', error: 'bad file', tools: [], costToday: 0, avg7: 0 },
    { state: 'runs' },
  ]
  const sidebar = readSidebar(empty, { type: 'jobs', jobs: [], kagelets }, NOW)
  assert.deepEqual(sidebar.kagelets.map(k => [k.title, k.mark, k.meta]), [['cost-watch', 'needs', '2h'], ['release-notes', 'sched', '10m'], ['inbox', 'idle', 'paused'], ['broken-one', 'idle', 'broken']])
})

test('a connector shows on, off, or what it needs to be set up', () => {
  const rows = [
    { name: 'email', state: 'on', step: '' },
    { name: 'voice', state: 'off', step: 'run kage connector on voice to turn it back on' },
    { name: 'github', state: 'unset', missing: ['githubSecret'], step: 'run kage connector on github' },
  ]
  const { connectors } = readSidebar(empty, { type: 'connectors', rows }, NOW)
  assert.deepEqual(connectors, [
    { key: 'email', title: 'Email', mark: 'plug', meta: 'on' },
    { key: 'voice', title: 'Voice', mark: 'idle', meta: 'off' },
    { key: 'github', title: 'GitHub', mark: 'idle', meta: 'set up' },
  ])
})

test('an answer of the wrong shape or an error event leaves that section as it was', () => {
  const before = readSidebar(empty, { type: 'waiting', rows: [{ when: new Date(NOW).toISOString(), place: 'p', thread: 't', what: 'w', link: '' }] }, NOW)
  assert.deepEqual(readSidebar(before, { type: 'waiting', error: 'Kage is not running' }, NOW), before)
  assert.deepEqual(readSidebar(before, { type: 'waiting', rows: 'nope' }, NOW), before)
  assert.deepEqual(readSidebar(before, null, NOW), before)
})

test('the main Kage chat is pinned first as Kage, and never listed again among the chats', () => {
  const rows = [
    { key: 'C0TEST1:2.2', place: '#ops', connector: 'slack', state: 'idle', lastSeen: NOW - 5 * MIN },
    { key: 'dm', place: 'DM with Kage', connector: 'slack', state: 'working', lastSeen: NOW - 10 * DAY },
  ]
  const s = readSidebar(empty, { type: 'threads', rows }, NOW)
  assert.deepEqual(s.pinned, { key: 'dm', title: 'Kage', mark: 'work', meta: '', opens: ['dm'] })
  assert.deepEqual(s.chats.flatMap(g => g.rows.map(r => r.key)), ['C0TEST1:2.2'])
  assert.deepEqual(readSidebar(empty, { type: 'threads', rows: rows.slice(0, 1) }, NOW).pinned, { key: 'dm', title: 'Kage', mark: 'idle', meta: '', opens: ['dm'] })
})

test('each row says which chats it can open, best first, and a question in Slack keeps its link', () => {
  const s1 = readSidebar(empty, { type: 'jobs', jobs: [{ id: 'j1', key: 'C0TEST1:1.1', paused: false, trigger: null, when: 'daily', prompt: 'Digest' }], kagelets: [{ name: 'seo', key: 'C0TEST2:2.2', state: 'runs' }] }, NOW)
  assert.deepEqual(s1.jobs[0]!.opens, ['C0TEST1:1.1#side-job-j1', 'C0TEST1:1.1'])
  assert.deepEqual(s1.kagelets[0]!.opens, ['C0TEST2:2.2#side-kagelet-seo'])
  const s2 = readSidebar(empty, { type: 'waiting', rows: [{ when: new Date(NOW).toISOString(), place: 'DM', thread: 'D0TEST1:3.3', what: 'Merge it?', link: 'https://x.slack.com/archives/D0TEST1/p3' }] }, NOW)
  assert.deepEqual([s2.needs[0]!.opens, s2.needs[0]!.link], [['D0TEST1:3.3'], 'https://x.slack.com/archives/D0TEST1/p3'])
  const s3 = readSidebar(empty, { type: 'threads', rows: [{ key: 'C0TEST1:1.1', place: '#ops', connector: 'slack', state: 'idle', lastSeen: NOW }] }, NOW)
  assert.deepEqual(s3.chats[0]!.rows[0]!.opens, ['C0TEST1:1.1'])
})
