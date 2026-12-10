import { test } from 'node:test'
import assert from 'node:assert/strict'
import { capRows, chatKeyOf, jobName, MAIN_ROW, matchRows, nextWaiting, readSidebar, rowId, sidebarSections, waitingSidebar, type SideRow, type Sidebar } from '../sidebar.ts'

const NOW = new Date(2026, 10, 29, 15, 0).getTime()
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
const empty: Sidebar = { pinned: MAIN_ROW, needs: [], chats: [], known: [], jobs: [], kagelets: [], connectors: [], mine: [], archived: [] }

test('chats group as Today, This week and Older, newest first, each titled by its topic with its place under it', () => {
  const rows = [
    { key: 'C0TEST1:2.2', place: '#ops', connector: 'slack', state: 'working', lastSeen: NOW - 5 * MIN, topic: 'why did builds drop' },
    { key: 'wa:1', place: 'Asha', connector: 'whatsapp', state: 'asking', lastSeen: NOW - 2 * HOUR },
    { key: 'mail:1', place: 'Invoice', connector: 'email', state: 'closed', lastSeen: NOW - 3 * DAY },
    { key: 'voice:1', place: 'Call', connector: 'voice', state: 'quiet', lastSeen: NOW - 40 * DAY },
    { key: 'bad', place: 7 },
  ]
  const { chats } = readSidebar(empty, { type: 'threads', rows }, NOW)
  assert.deepEqual(chats.map(g => [g.title, g.rows.map(r => r.key)]), [['Working', ['C0TEST1:2.2']], ['Today', ['wa:1']], ['This week', ['mail:1']], ['Older', ['voice:1']]])
  assert.deepEqual(chats[0]!.rows[0], { kind: 'chat', key: 'C0TEST1:2.2', title: 'why did builds drop', sub: '#ops', mark: 'work', connector: 'slack', meta: '5m', opens: ['C0TEST1:2.2'] })
  assert.deepEqual(chats[1]!.rows[0], { kind: 'chat', key: 'wa:1', title: 'Asha', sub: 'WhatsApp', mark: 'needs', connector: 'whatsapp', meta: '2h', opens: ['wa:1'] })
})

test('every chat Kage is working on sits in Working at the top, however old it is', () => {
  const rows = [
    { key: 'C0TEST1:1.1', place: '#ops', connector: 'slack', state: 'starting', lastSeen: NOW - 3 * DAY },
    { key: 'C0TEST1:2.2', place: '#ops', connector: 'slack', state: 'working', lastSeen: NOW - 5 * MIN },
    { key: 'C0TEST1:3.3', place: '#ops', connector: 'slack', state: 'quiet', lastSeen: NOW - 10 * MIN },
  ]
  const { chats } = readSidebar(empty, { type: 'threads', rows }, NOW)
  assert.deepEqual(chats.map(g => [g.title, g.rows.map(r => r.key)]), [['Working', ['C0TEST1:2.2', 'C0TEST1:1.1']], ['Today', ['C0TEST1:3.3']]])
})

test("a job's or a kagelet's own lane is not a chat in the list, but it stays a chat they can open", () => {
  const rows = [
    { key: 'C0TEST1:2.2', place: '#ops', connector: 'slack', state: 'idle', lastSeen: NOW },
    { key: 'C0TEST1:2.2#side-job-j1', place: '#ops (job)', connector: 'slack', state: 'idle', lastSeen: NOW },
    { key: 'C0TEST1:3.3#side-kagelet-seo', place: '#ops (side)', connector: 'slack', state: 'idle', lastSeen: NOW },
  ]
  const s = readSidebar(empty, { type: 'threads', rows }, NOW)
  assert.deepEqual(s.chats.flatMap(g => g.rows.map(r => r.key)), ['C0TEST1:2.2'])
  assert.deepEqual(s.known, ['C0TEST1:2.2', 'C0TEST1:2.2#side-job-j1', 'C0TEST1:3.3#side-kagelet-seo'])
})

test('each chat state gets the mark the design gives it, and a quiet chat shows where it lives instead of a blank', () => {
  const marks = ['asking', 'working', 'starting', 'watching', 'queued', 'held', 'quiet', 'closed'].map(state =>
    readSidebar(empty, { type: 'threads', rows: [{ key: state, place: state, connector: 'slack', state, lastSeen: NOW }] }, NOW).chats[0]!.rows[0]!.mark)
  assert.deepEqual(marks, ['needs', 'work', 'work', 'watch', 'channel', 'channel', 'channel', 'channel'])
  const glyph = (key: string, connector: string) => readSidebar(empty, { type: 'threads', rows: [{ key, place: 'p', connector, state: 'quiet', lastSeen: NOW }] }, NOW).chats[0]!.rows[0]!.mark
  const groupDm = readSidebar(empty, { type: 'threads', rows: [{ key: 'C0TEST9:1.1', place: 'group DM: Bo, Sam', connector: 'slack', state: 'quiet', lastSeen: NOW }] }, NOW).chats[0]!.rows[0]!.mark
  assert.equal(groupDm, 'dm')
  assert.deepEqual([glyph('D0TEST1:1.1', 'slack'), glyph('mac:1', 'mac'), glyph('mail:1', 'email'), glyph('gh:1', 'github')], ['dm', 'mac', 'mail', 'code'])
  const own = [['voice', 'call'], ['siri', 'siri'], ['sms', 'dm'], ['whatsapp', 'whatsapp'], ['meeting', 'meet']]
  assert.deepEqual(own.map(([connector]) => glyph(`${connector}:1`, connector!)), own.map(([, mark]) => mark))
})

test('Needs you lists what waits on the owner, newest first', () => {
  const rows = [
    { when: new Date(NOW - 3 * HOUR).toISOString(), place: '#ops', thread: 'C0TEST1:1.1', what: 'Retry 1,204 calls?', link: '' },
    { when: new Date(NOW - 30_000).toISOString(), place: 'DM with Kage', thread: 'dm', what: 'Approve the deploy?', link: '' },
  ]
  const { needs } = readSidebar(empty, { type: 'waiting', rows }, NOW)
  assert.deepEqual(needs, [
    { kind: 'needs', key: 'dm', title: 'Approve the deploy?', sub: 'DM with Kage', mark: 'needs', meta: 'now', opens: ['dm'] },
    { kind: 'needs', key: 'C0TEST1:1.1', title: 'Retry 1,204 calls?', sub: '#ops', mark: 'needs', meta: '3h', opens: ['C0TEST1:1.1'] },
  ])
})

test('a job is a watch when a trigger wakes it, a schedule otherwise, and paused when paused, named by the first clause of its prompt', () => {
  const rows = [
    { id: 'j1', paused: false, place: '#ops', trigger: 'a message in #alerts', when: 'live', prompt: 'Watch deploy alerts' },
    { id: 'j2', paused: false, place: 'DM with Kage', trigger: null, when: 'every day at 08:30', prompt: 'Morning digest. Read the inbox and post five lines.' },
    { id: 'j3', paused: true, place: '#ops', trigger: null, when: 'paused', prompt: 'Release desk night watch for Robin and Priya in the deploy thread, every build' },
  ]
  const { jobs } = readSidebar(empty, { type: 'jobs', jobs: rows, kagelets: [] }, NOW)
  assert.deepEqual(jobs.map(j => [j.kind, j.title, j.sub, j.mark, j.meta]), [
    ['job', 'Watch deploy alerts', 'live · #ops', 'watch', ''],
    ['job', 'Morning digest', 'every day at 08:30 · DM with Kage', 'sched', ''],
    ['job', 'Release desk night watch for Robin and Priya in…', 'paused · #ops', 'pause', ''],
  ])
  assert.equal(jobName('(for Priya) check the builds. Then post.'), 'check the builds')
  assert.equal(jobName('Acme (org 12345) hourly watch: build counts'), 'Acme hourly watch')
  assert.equal(jobName('Probe wake for the owner (Sam'), 'Probe wake for the owner')
  assert.equal(readSidebar(empty, { type: 'jobs', jobs: [{ id: 'j9', paused: false, place: '#ops', trigger: null, when: 'daily', prompt: '' }], kagelets: [] }, NOW).jobs[0]?.title, '#ops')
})

test('a kagelet that needs the owner says so, a broken one shows failed, a paused one shows paused, and a running one shows its last run', () => {
  const kagelets = [
    { name: 'cost-watch', state: 'runs', tools: [], costToday: 0, avg7: 0, lastRun: NOW - 2 * HOUR, result: { at: NOW, summary: 's', needs: 'raise the cap?' } },
    { name: 'release-notes', state: 'runs', tools: [], costToday: 0, avg7: 0, lastRun: NOW - 10 * MIN, cron: '0 9 * * 5' },
    { name: 'inbox', state: 'paused', tools: [], costToday: 0, avg7: 0 },
    { name: 'broken-one', state: 'broken', error: 'bad file', tools: [], costToday: 0, avg7: 0 },
    { state: 'runs' },
  ]
  const sidebar = readSidebar(empty, { type: 'jobs', jobs: [], kagelets }, NOW)
  assert.deepEqual(sidebar.kagelets.map(k => [k.title, k.mark, k.meta]), [['cost-watch', 'needs', '2h'], ['release-notes', 'sched', '10m'], ['inbox', 'pause', 'paused'], ['broken-one', 'failed', 'broken']])
})

test('a connector shows on, off, or what it needs to be set up', () => {
  const rows = [
    { name: 'email', state: 'on', step: '' },
    { name: 'voice', state: 'off', step: 'run kage connector on voice to turn it back on' },
    { name: 'github', state: 'unset', missing: ['githubSecret'], step: 'run kage connector on github' },
  ]
  const { connectors } = readSidebar(empty, { type: 'connectors', rows }, NOW)
  assert.deepEqual(connectors, [
    { kind: 'connector', key: 'email', title: 'Email', connector: 'email', mark: 'plug', meta: 'on' },
    { kind: 'connector', key: 'voice', title: 'Voice', connector: 'voice', mark: 'idle', meta: 'off' },
    { kind: 'connector', key: 'github', title: 'GitHub', connector: 'github', mark: 'idle', meta: 'not set up' },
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
  assert.deepEqual(s.pinned, { kind: 'main', key: 'dm', title: 'Kage', mark: 'work', meta: '', opens: ['dm'] })
  assert.deepEqual(s.chats.flatMap(g => g.rows.map(r => r.key)), ['C0TEST1:2.2'])
  assert.deepEqual(readSidebar(empty, { type: 'threads', rows: rows.slice(0, 1) }, NOW).pinned, { kind: 'main', key: 'dm', title: 'Kage', mark: 'idle', meta: '', opens: ['dm'] })
})

test('each row says which chats it can open, best first', () => {
  const s1 = readSidebar(empty, { type: 'jobs', jobs: [{ id: 'j1', key: 'C0TEST1:1.1', paused: false, trigger: null, when: 'daily', prompt: 'Digest' }], kagelets: [{ name: 'seo', key: 'C0TEST2:2.2#side-kagelet-seo', state: 'runs' }] }, NOW)
  assert.deepEqual(s1.jobs[0]!.opens, ['C0TEST1:1.1#side-job-j1', 'C0TEST1:1.1'])
  assert.deepEqual(s1.kagelets[0]!.opens, ['C0TEST2:2.2#side-kagelet-seo'])
  const s2 = readSidebar(empty, { type: 'waiting', rows: [{ when: new Date(NOW).toISOString(), place: 'DM', thread: 'D0TEST1:3.3', what: 'Merge it?', link: 'https://x.slack.com/archives/D0TEST1/p3' }] }, NOW)
  assert.deepEqual(s2.needs[0]!.opens, ['D0TEST1:3.3'])
  const s3 = readSidebar(empty, { type: 'threads', rows: [{ key: 'C0TEST1:1.1', place: '#ops', connector: 'slack', state: 'idle', lastSeen: NOW }] }, NOW)
  assert.deepEqual(s3.chats[0]!.rows[0]!.opens, ['C0TEST1:1.1'])
})

test('search finds rows by every word in any order, across needs, chats of any age, kagelets and jobs', () => {
  let s = readSidebar(empty, { type: 'threads', rows: [
    { key: 'C1:1.1', place: '#prod-alerts', connector: 'slack', state: 'idle', lastSeen: NOW - 40 * DAY, topic: 'why did builds drop' },
    { key: 'C1:2.2', place: '#ops', connector: 'slack', state: 'idle', lastSeen: NOW, topic: 'deploy the hub' },
  ] }, NOW)
  s = readSidebar(s, { type: 'jobs', jobs: [{ id: 'j1', paused: false, place: '#prod-alerts', trigger: null, when: 'hourly', prompt: 'Builds watch for Acme' }], kagelets: [{ name: 'builds-check', state: 'paused' }] }, NOW)
  assert.deepEqual(matchRows(s, 'BUILDS').map(rowId), ['chat:C1:1.1', 'kagelet:builds-check', 'job:j1'])
  assert.deepEqual(matchRows(s, 'prod drop').map(rowId), ['chat:C1:1.1'])
  assert.deepEqual(matchRows(s, 'nothing here'), [])
})

test('a job and a kagelet keep the details the panel shows, read at the boundary', () => {
  const s = readSidebar(empty, { type: 'jobs', jobs: [
    { id: 'j1', key: 'C1:1.1', paused: false, place: '#ops', trigger: null, when: 'hourly, next 13:00', next: '2026-11-29T13:00:00.000Z', model: 'sonnet', blocked: ['db_write'], prompt: 'Builds watch' },
  ], kagelets: [
    { name: 'seo', key: 'C2:2.2#side-kagelet-seo', state: 'runs', cron: '0 9 * * *', tools: ['WebSearch'], lastRun: NOW - HOUR, next: NOW + HOUR, costToday: 0.5, avg7: 0.25, result: { at: NOW, summary: 'ranked 3rd', needs: 'approve the post?' }, why: 'track ranking', model: 'haiku', link: 'https://x.slack.com/archives/C2/p2' },
  ] }, NOW)
  assert.deepEqual(s.jobs[0]!.info, { kind: 'job', id: 'j1', place: '#ops', when: 'hourly, next 13:00', next: Date.parse('2026-11-29T13:00:00.000Z'), model: 'sonnet', blocked: ['db_write'], prompt: 'Builds watch', paused: false })
  assert.deepEqual(s.kagelets[0]!.info, { kind: 'kagelet', name: 'seo', state: 'runs', cron: '0 9 * * *', tools: ['WebSearch'], lastRun: NOW - HOUR, next: NOW + HOUR, costToday: 0.5, avg7: 0.25, summary: 'ranked 3rd', needs: 'approve the post?', why: 'track ranking', model: 'haiku' })
})

test('a row opens the first of its chats Kage has saved, and an ask posted in another channel finds its chat by the same Slack message', () => {
  const known = ['C0TEST1:5.5', 'C0TEST2:1795877359.124079']
  assert.equal(chatKeyOf({ key: 'K', opens: ['C0NONE:1.1', 'C0TEST1:5.5'] }, known), 'C0TEST1:5.5')
  assert.equal(chatKeyOf({ key: 'D0TEST9:1795877359.124079', opens: ['D0TEST9:1795877359.124079'] }, known), 'C0TEST2:1795877359.124079')
  assert.equal(chatKeyOf({ key: 'D0TEST9:2.2', opens: ['D0TEST9:2.2'] }, known), 'D0TEST9:2.2')
  assert.equal(chatKeyOf({ key: 'mac:7' }, known), 'mac:7')
})

test('the same ask recorded twice in one thread shows once', () => {
  const row = { when: new Date(NOW).toISOString(), place: '#ops', thread: 'C0TEST1:1.1', what: 'Retry?', link: '' };
  const needs = readSidebar(empty, { type: 'waiting', rows: [{ ...row, when: new Date(NOW - 2 * 3_600_000).toISOString() }, row] }, NOW).needs;
  assert.deepEqual(needs.map(r => r.meta), ['now']);
});

test('chats started on this Mac list under Chats with kage and everything else under Elsewhere, pinned first, archived ones apart', () => {
  const rows = [
    { key: 'mac:1', place: 'Mac', connector: 'mac', state: 'idle', lastSeen: NOW - 9 * MIN, topic: 'Mac app fonts' },
    { key: 'mac:2', place: 'Mac', connector: 'mac', state: 'working', lastSeen: NOW - 8 * MIN, topic: 'Stripe cleanup' },
    { key: 'C0TEST1:1.1', place: '#ops', connector: 'slack', state: 'idle', lastSeen: NOW - 7 * MIN, topic: 'Calls' },
    { key: 'C0TEST1:2.2', place: '#ops', connector: 'slack', state: 'idle', lastSeen: NOW - 6 * MIN, topic: 'Old', title: 'Renamed', pinned: true },
    { key: 'C0TEST1:3.3', place: '#ops', connector: 'slack', state: 'idle', lastSeen: NOW - 5 * MIN, topic: 'Gone', archived: NOW - MIN },
  ]
  const s = readSidebar(empty, { type: 'threads', rows }, NOW)
  const sections = sidebarSections(s)
  assert.deepEqual(sections.kage.map(r => r.key), [MAIN_ROW.key, 'mac:2', 'mac:1'])
  assert.deepEqual(sections.elsewhere.map(r => [r.key, r.title, r.pinned]), [['C0TEST1:2.2', 'Renamed', true], ['C0TEST1:1.1', 'Calls', undefined]])
  assert.deepEqual(sections.archived.map(r => r.key), ['C0TEST1:3.3'])
})

test('archived kagelets list apart and a restored one returns to Kagelets', () => {
  const answer = { type: 'jobs', jobs: [], kagelets: [{ name: 'a', state: 'runs' }], archivedKagelets: [{ name: 'b', state: 'paused', archived: 5 }] }
  const s = readSidebar(empty, answer, NOW)
  assert.deepEqual(sidebarSections(s).kagelets.map(r => r.key), ['a'])
  assert.deepEqual(sidebarSections(s).archived.map(r => r.key), ['b'])
})

test('a long list shows its first rows and the one that is open within the limit, and says how many it hides', () => {
  const rows = Array.from({ length: 12 }, (_, i): SideRow => ({ kind: 'chat', key: `k${i}`, title: `t${i}`, mark: 'idle', meta: '' }))
  const short = capRows(rows.slice(0, 5), 8, undefined)
  assert.deepEqual([short.shown.length, short.hidden], [5, 0])
  const capped = capRows(rows, 8, undefined)
  assert.deepEqual([capped.shown.map(r => r.key), capped.hidden], [rows.slice(0, 8).map(r => r.key), 4])
  const open = capRows(rows, 8, rowId(rows[10]!))
  assert.deepEqual([open.shown.map(r => r.key), open.hidden], [[...rows.slice(0, 7).map(r => r.key), 'k10'], 4])
})

test('a list keeps every pinned, working, waiting or failed chat, fills the rest with recent ones, and hides chats older than a week', () => {
  const row = (key: string, extra: Partial<SideRow> = {}): SideRow => ({ kind: 'chat', key, title: key, mark: 'idle', meta: '', ...extra })
  const rows = [row('work', { mark: 'work' }), row('new1'), row('new2'), row('new3'), row('new4'), row('pin', { pinned: true }), row('ask', { mark: 'needs' }), row('old1', { older: true }), row('bad', { mark: 'failed', older: true })]
  const { shown, hidden } = capRows(rows, 5, undefined)
  assert.deepEqual([shown.map(r => r.key), hidden], [['work', 'new1', 'pin', 'ask', 'bad'], 4])
  assert.deepEqual(capRows([row('old1', { older: true }), row('old2', { older: true })], 5, `chat:old2`).shown.map(r => r.key), ['old2'])
})

test('a chat last seen over a week ago is marked older, and nothing newer is', () => {
  const rows = [
    { key: 'mac:1', place: 'Mac', connector: 'mac', state: 'quiet', lastSeen: NOW - 2 * DAY },
    { key: 'mac:2', place: 'Mac', connector: 'mac', state: 'quiet', lastSeen: NOW - 9 * DAY },
    { key: 'mac:3', place: 'Mac', connector: 'mac', state: 'working', lastSeen: NOW - 9 * DAY },
  ]
  const { chats } = readSidebar(empty, { type: 'threads', rows }, NOW)
  assert.deepEqual(chats.flatMap(g => g.rows).map(r => [r.key, r.older]), [['mac:3', undefined], ['mac:1', undefined], ['mac:2', true]])
})

test('a chat whose place is only its own first words shows its source under the title, not the same words twice', () => {
  const sub = (topic: string, place: string, connector: string) => readSidebar(empty, { type: 'threads', rows: [{ key: `${connector}:1`, place, topic, connector, state: 'quiet', lastSeen: NOW }] }, NOW).chats[0]!.rows[0]!.sub
  assert.equal(sub('hey howdy', 'hey howdy', 'mac'), 'Mac')
  assert.equal(sub('Test from the app bridge', 'Test from the a', 'mac'), 'Mac')
  assert.equal(sub('Pricing question', 'Asha', 'whatsapp'), 'WhatsApp · Asha')
})

test('a chat list title drops Slack markup, and a stub topic gives way to the place', () => {
  const title = (topic: string | undefined, place: string) => readSidebar(empty, { type: 'threads', rows: [{ key: 'C0TEST1:1.1', place, topic, connector: 'slack', state: 'quiet', lastSeen: NOW }] }, NOW).chats[0]!.rows[0]!
  assert.equal(title('<!here> thanks, see <mailto:a@b.io|a@b.io>', '#sales').title, 'thanks, see a@b.io')
  const stub = title('No', 'Pick a type pairing for the Mac app chat')
  assert.deepEqual([stub.title, stub.sub], ['Pick a type pairing for the Mac app chat', undefined])
  assert.equal(title('(empty: they only tagged you)', '#prod-alerts').title, '#prod-alerts')
})

const ask = (key: string, what: string, place = '#ops'): SideRow => ({ kind: 'needs', key, title: what, sub: place, mark: 'needs', meta: '1h', opens: [key] })
const card = (id: string, key: string, at: number, tool = 'Bash') => ({ id, key, tool, preview: 'x', at, always: false })
const chat = (key: string, title: string): SideRow => ({ kind: 'chat', key, title, mark: 'channel', meta: '1h', opens: [key] })
const withChats = (...rows: SideRow[]): Sidebar => ({ ...empty, chats: [{ title: 'Today', rows }] })

test('what waits on the owner lands on the chat it belongs to, and the row says what it waits for', () => {
  const s = { ...withChats(chat('C0TEST1:1.1', 'Billing fix'), chat('mac:m1', 'Dials')), needs: [ask('C0TEST1:1.1', 'Merge PR 2391?')] }
  const { sidebar } = waitingSidebar(s, [card('c1', 'mac:m1', 5)])
  const rows = sidebar.chats[0]!.rows
  assert.deepEqual(rows.map(r => [r.key, r.waiting, r.mark]), [['C0TEST1:1.1', 'Merge PR 2391?', 'needs'], ['mac:m1', 'Run this command?', 'needs']])
  assert.deepEqual(sidebar.needs, [])
})

test('a question asked in the DM with Kage, or a card from it, waits on the main chat', () => {
  const s = { ...empty, needs: [ask('D0TEST1:', 'Approve the deploy?', 'DM with Kage')] }
  assert.equal(waitingSidebar(s, []).sidebar.pinned.waiting, 'Approve the deploy?')
  assert.equal(waitingSidebar(empty, [card('c1', 'dm', 5, 'Write')]).sidebar.pinned.waiting, 'Let Kage use Write?')
})

test('a question in a thread with no chat row stays as a row of its own, named by its place', () => {
  const { sidebar } = waitingSidebar({ ...empty, needs: [ask('C0TEST9:9.9', 'Post the draft?', '#sales')] }, [])
  assert.deepEqual(sidebar.needs.map(r => [r.title, r.waiting, r.sub, r.connector]), [['#sales', 'Post the draft?', undefined, 'slack']])
  assert.deepEqual(sidebarSections({ ...sidebar, chats: [{ title: 'Today', rows: [chat('C0TEST1:1.1', 'Calls')] }] }).elsewhere.map(r => r.title), ['#sales', 'Calls'])
})

test('the next waiting chat goes approvals first, oldest first, then questions oldest first, each chat once', () => {
  const s = { ...withChats(chat('C0TEST1:1.1', 'A'), chat('mac:m1', 'B'), chat('mac:m2', 'C'), chat('mac:m3', 'D')), needs: [ask('C0TEST1:1.1', 'newer?'), ask('mac:m2', 'older?'), ask('mac:m3', 'oldest?')] }
  const { queue } = waitingSidebar(s, [card('c2', 'mac:m1', 9), card('c1', 'mac:m3', 3)])
  assert.deepEqual(queue.map(r => r.key), ['mac:m3', 'mac:m1', 'mac:m2', 'C0TEST1:1.1'])
})

test('two questions in one thread with no chat row make one row with the newest question, found by its question in search', () => {
  const s = { ...empty, needs: [ask('C0TEST1:1.1', 'Post the draft?', '#sales'), ask('C0TEST1:1.1', 'Tag Asha too?', '#sales')] }
  const { sidebar, queue } = waitingSidebar(s, [])
  assert.deepEqual(sidebar.needs.map(r => [rowId(r), r.waiting]), [[rowId(sidebar.needs[0]!), 'Post the draft?']])
  assert.equal(queue.length, 1)
  assert.deepEqual(matchRows(sidebar, 'draft').map(r => r.key), ['C0TEST1:1.1'])
})

test('Next opens the oldest wait first, then the one after the open chat, and wraps around', () => {
  const queue = [chat('a', 'A'), chat('b', 'B'), chat('c', 'C')]
  assert.equal(nextWaiting(queue, undefined)?.key, 'a')
  assert.equal(nextWaiting(queue, queue[0])?.key, 'b')
  assert.equal(nextWaiting(queue, queue[2])?.key, 'a')
  assert.equal(nextWaiting(queue, chat('z', 'Z'))?.key, 'a')
  assert.equal(nextWaiting([], undefined), undefined)
})
