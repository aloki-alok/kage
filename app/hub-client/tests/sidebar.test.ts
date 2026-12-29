import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAIN_CHAT } from '../../../src/core/app-contract.ts'
import { capRows, cardQuestion, chatKeyOf, jobName, MAIN_ROW, matchRows, nextWait, readSidebar, rowId, sidebarSections, waitingSidebar, waitsOf, type SideRow, type Sidebar } from '../sidebar.ts'
import { reopenFields } from '../handled.ts'

const NOW = new Date(2026, 10, 29, 15, 0).getTime()
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
const empty: Sidebar = { pinned: MAIN_ROW, needs: [], handled: [], chats: [], known: [], jobs: [], kagelets: [], connectors: [], archived: [] }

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
  assert.deepEqual(chats[0]!.rows[0], { kind: 'chat', key: 'C0TEST1:2.2', title: 'why did builds drop', sub: '#ops', place: '#ops', mark: 'work', connector: 'slack', meta: '5m', opens: ['C0TEST1:2.2'], at: NOW - 5 * MIN })
  assert.deepEqual(chats[1]!.rows[0], { kind: 'chat', key: 'wa:1', title: 'Asha', sub: 'WhatsApp', place: 'Asha', mark: 'needs', connector: 'whatsapp', meta: '2h', opens: ['wa:1'], at: NOW - 2 * HOUR })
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
  assert.deepEqual(marks, ['needs', 'work', 'work', 'watch', 'queued', 'held', 'channel', 'channel'])
  const glyph = (key: string, connector: string) => readSidebar(empty, { type: 'threads', rows: [{ key, place: 'p', connector, state: 'quiet', lastSeen: NOW }] }, NOW).chats[0]!.rows[0]!.mark
  const groupDm = readSidebar(empty, { type: 'threads', rows: [{ key: 'C0TEST9:1.1', place: 'group DM: Bo, Sam', connector: 'slack', state: 'quiet', lastSeen: NOW }] }, NOW).chats[0]!.rows[0]!.mark
  assert.equal(groupDm, 'dm')
  assert.deepEqual([glyph('D0TEST1:1.1', 'slack'), glyph('mac:1', 'mac'), glyph('mail:1', 'email'), glyph('gh:1', 'github')], ['dm', 'mac', 'mail', 'code'])
  const own = [['voice', 'call'], ['siri', 'siri'], ['sms', 'dm'], ['whatsapp', 'whatsapp'], ['meeting', 'meet']]
  assert.deepEqual(own.map(([connector]) => glyph(`${connector}:1`, connector!)), own.map(([, mark]) => mark))
})

test('a chat whose last step failed shows the failed mark, and a live state wins over it', () => {
  const mark = (state: string, failed?: boolean) => readSidebar(empty, { type: 'threads', rows: [{ key: 'k', place: 'p', connector: 'slack', state, lastSeen: NOW, ...(failed && { failed: true }) }] }, NOW).chats.flatMap(g => g.rows)[0]!.mark
  assert.equal(mark('closed', true), 'failed')
  assert.equal(mark('quiet', true), 'failed')
  assert.equal(mark('working', true), 'work')
  assert.equal(mark('asking', true), 'needs')
  assert.equal(mark('closed'), 'channel')
})

test('a paused job question shows without its job id, and the full question still goes back with the answer', () => {
  const what = 'Bring back “Paper watch”? (job ab12cd34)';
  const [need] = readSidebar(empty, { type: 'waiting', rows: [{ when: new Date(NOW - HOUR).toISOString(), thread: 'D1:1.1', what }] }, NOW).needs;
  assert.deepEqual([need!.title, need!.what], ['Bring back “Paper watch”?', what]);
});

test('a question carries its brief to the wait, and an older question without one carries none', () => {
  const brief = { about: 'The number shop.', now: 'The fix is merged.', pick: 'Ship it now.' };
  const at = (hours: number) => new Date(NOW - hours * HOUR).toISOString();
  const side = readSidebar(empty, { type: 'waiting', rows: [{ when: at(1), thread: 'C0TEST1:1.1', what: 'Ship it?', brief }, { when: at(2), thread: 'C0TEST1:2.2', what: 'Restart it?' }, { when: at(3), thread: 'C0TEST1:3.3', what: 'Half?', brief: { about: 'x' } }] }, NOW);
  const waits = waitsOf(side, side.needs, []);
  assert.deepEqual(waits.map(w => [w.headline, w.brief]), [['Half?', undefined], ['Restart it?', undefined], ['Ship it?', brief]]);
});

test('a question with options carries them to the wait, and a question without them carries none', () => {
  const rows = [{ when: new Date(NOW - HOUR).toISOString(), place: '#ops', thread: 'C0TEST1:1.1', what: 'Ship Friday?', options: ['Ship it Friday', 'Wait for Monday'] }, { when: new Date(NOW - 2 * HOUR).toISOString(), place: '#ops', thread: 'C0TEST1:2.2', what: 'Restart it?' }]
  const s = readSidebar(empty, { type: 'waiting', rows }, NOW)
  const waits = waitsOf(s, s.needs, [])
  assert.deepEqual(waits.find(w => w.headline === 'Ship Friday?')?.options, ['Ship it Friday', 'Wait for Monday'])
  assert.equal('options' in waits.find(w => w.headline === 'Restart it?')!, false)
})

test('Needs you lists what waits on the owner, newest first', () => {
  const rows = [
    { when: new Date(NOW - 3 * HOUR).toISOString(), place: '#ops', thread: 'C0TEST1:1.1', what: 'Retry 1,204 calls?', link: '' },
    { when: new Date(NOW - 30_000).toISOString(), place: 'DM with Kage', thread: 'dm', what: 'Approve the deploy?', link: '' },
  ]
  const { needs } = readSidebar(empty, { type: 'waiting', rows }, NOW)
  assert.deepEqual(needs, [
    { kind: 'needs', key: 'dm', title: 'Approve the deploy?', sub: 'DM with Kage', place: 'DM with Kage', mark: 'needs', meta: 'now', opens: ['dm'], at: NOW - 30_000 },
    { kind: 'needs', key: 'C0TEST1:1.1', title: 'Retry 1,204 calls?', sub: '#ops', place: '#ops', mark: 'needs', meta: '3h', opens: ['C0TEST1:1.1'], at: NOW - 3 * HOUR },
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
  assert.deepEqual(s.kagelets[0]!.info, { kind: 'kagelet', name: 'seo', state: 'runs', cron: '0 9 * * *', tools: ['WebSearch'], lastRun: NOW - HOUR, next: NOW + HOUR, costToday: 0.5, avg7: 0.25, summary: 'ranked 3rd', needs: 'approve the post?', why: 'track ranking', model: 'haiku', reported: NOW })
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

test('Kage has one chat: chats started on this Mac list with every other place, pinned first, archived ones apart', () => {
  const rows = [
    { key: 'mac:1', place: 'Mac', connector: 'mac', state: 'idle', lastSeen: NOW - 9 * MIN, topic: 'Mac app fonts' },
    { key: 'mac:2', place: 'Mac', connector: 'mac', state: 'working', lastSeen: NOW - 8 * MIN, topic: 'Stripe cleanup' },
    { key: 'C0TEST1:1.1', place: '#ops', connector: 'slack', state: 'idle', lastSeen: NOW - 7 * MIN, topic: 'Calls' },
    { key: 'C0TEST1:2.2', place: '#ops', connector: 'slack', state: 'idle', lastSeen: NOW - 6 * MIN, topic: 'Old', title: 'Renamed', pinned: true },
    { key: 'C0TEST1:3.3', place: '#ops', connector: 'slack', state: 'idle', lastSeen: NOW - 5 * MIN, topic: 'Gone', archived: NOW - MIN },
  ]
  const s = readSidebar(empty, { type: 'threads', rows }, NOW)
  const sections = sidebarSections(s)
  assert.deepEqual(sections.elsewhere.map(r => [r.key, r.title, r.pinned]), [['C0TEST1:2.2', 'Renamed', true], ['mac:2', 'Stripe cleanup', undefined], ['C0TEST1:1.1', 'Calls', undefined], ['mac:1', 'Mac app fonts', undefined]])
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
  assert.equal(sub('hey check this out.', 'hey check this out ', 'mac'), 'Mac')
  assert.equal(sub('Hiren', 'Hiren Patel', 'whatsapp'), 'WhatsApp · Hiren Patel')
  const renamed = readSidebar(empty, { type: 'threads', rows: [{ key: 'mac:9', title: 'Launch notes', place: 'Asha', topic: '<!here>', connector: 'mac', state: 'quiet', lastSeen: NOW }] }, NOW).chats[0]!.rows[0]!
  assert.equal(renamed.sub, 'Mac · Asha')
  assert.equal(sub('hey kage app is released now', 'hey kage app is released now right and tagged ?', 'mac'), 'Mac')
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
const card = (id: string, key: string, at: number, tool = 'Bash') => ({ id, key, tool, preview: 'x', at, always: false, title: 'x' })
const chat = (key: string, title: string): SideRow => ({ kind: 'chat', key, title, mark: 'channel', meta: '1h', opens: [key] })
const withChats = (...rows: SideRow[]): Sidebar => ({ ...empty, chats: [{ title: 'Today', rows }] })

test('what waits on the owner marks the chat it belongs to, and leaves the other chats as they were', () => {
  const s = { ...withChats(chat('C0TEST1:1.1', 'Billing fix'), chat('mac:m1', 'Dials'), chat('mac:m2', 'Quiet')), needs: [ask('C0TEST1:1.1', 'Merge PR 2391?')] }
  const sidebar = waitingSidebar(s, [card('c1', 'mac:m1', 5)])
  assert.deepEqual(sidebar.chats.flatMap(g => g.rows).map(r => [r.key, r.mark]), [['C0TEST1:1.1', 'needs'], ['mac:m1', 'needs'], ['mac:m2', 'channel']])
  assert.equal(sidebar.chats[0]!.title, 'Waiting')
  assert.deepEqual(sidebar.needs, [])
})

test('a question asked in the DM with Kage, or a card from it, marks the main chat', () => {
  assert.equal(waitingSidebar({ ...empty, needs: [ask('D0TEST1:', 'Approve the deploy?', 'DM with Kage')] }, []).pinned.mark, 'needs')
  assert.equal(waitingSidebar(empty, [card('c1', 'dm', 5, 'Write')]).pinned.mark, 'needs')
  assert.equal(waitingSidebar(empty, []).pinned.mark, 'idle')
})

test('a question in a thread with no chat row gets one row, headlined by the question with its place under it', () => {
  const s = { ...empty, needs: [ask('C0TEST9:9.9', 'Post the draft?', '#sales'), ask('C0TEST9:9.9', 'Tag Asha too?', '#sales')] }
  const sidebar = waitingSidebar(s, [])
  assert.deepEqual(sidebar.needs.map(r => [r.title, r.sub, r.connector]), [['Post the draft?', '#sales', 'slack']])
  assert.deepEqual(matchRows(sidebar, 'draft').map(r => r.key), ['C0TEST9:9.9'])
  assert.deepEqual(sidebarSections({ ...sidebar, chats: [{ title: 'Today', rows: [chat('C0TEST1:1.1', 'Calls')] }] }).elsewhere.map(r => r.title), ['Post the draft?', 'Calls'])
})

test('a waiting question retitles a chat row with a weak title, and the sub line counts its waits', () => {
  const weak = { ...chat('D0TEST1:1.1', 'check'), sub: 'DM with Kage', place: 'DM with Kage' }
  const s = { ...withChats(weak), needs: [{ ...ask('D0TEST1:1.1', 'WhatsApp MCP: add to the export, or build it?', 'DM with Kage'), at: 9000 }, { ...ask('D0TEST1:1.1', 'And the build?', 'DM with Kage'), at: 5000 }] }
  const sidebar = waitingSidebar(s, [], 10_000)
  assert.deepEqual(sidebar.chats[0]!.rows.map(r => [r.title, r.sub, r.mark]), [['WhatsApp MCP: add to the export, or build it?', 'DM with Kage · question · now · 2 waiting', 'needs']])
  assert.deepEqual(sidebar.needs, [])
})

test('threads group under their source, newest first inside each, automations last', () => {
  const s = readSidebar(empty, { type: 'threads', rows: [
    { key: 'wa:1', place: 'Asha', connector: 'whatsapp', state: 'quiet', lastSeen: NOW - MIN },
    { key: 'C0TEST1:1.1', place: '#ops', connector: 'slack', state: 'quiet', lastSeen: NOW - 2 * MIN },
    { key: 'C0TEST1:2.2', place: '#eng', connector: 'slack', state: 'working', lastSeen: NOW - 3 * MIN },
    { key: 'mail:1', place: 'Inbox', connector: 'email', state: 'quiet', lastSeen: NOW - 4 * MIN },
    { key: 'mac:1', place: 'Mac', connector: 'mac', state: 'quiet', lastSeen: NOW - 5 * MIN },
  ] }, NOW);
  const withJob = { ...s, jobs: [{ kind: 'job' as const, key: 'job1', title: 'morning brief', mark: 'sched' as const, meta: '', opens: ['job1'] }] };
  const groups = waitingSidebar(withJob, [], NOW).chats.map(g => [g.title, g.rows.map(r => r.key)]);
  assert.deepEqual(groups, [
    ['Slack', ['C0TEST1:2.2', 'C0TEST1:1.1']],
    ['WhatsApp', ['wa:1']],
    ['Email', ['mail:1']],
    ['Mac', ['mac:1']],
    ['Automations', ['job1']],
  ]);
})

test('a chat that is working carries no sub line, and a quiet chat preview is capped short', () => {
  const long = 'x'.repeat(90);
  const s = readSidebar(empty, { type: 'threads', rows: [
    { key: 'C0TEST1:1.1', place: '#ops', connector: 'slack', state: 'working', lastSeen: NOW - MIN, topic: 'deploy the hub', preview: long },
    { key: 'C0TEST1:2.2', place: '#ops', connector: 'slack', state: 'quiet', lastSeen: NOW - 2 * MIN, topic: 'check the builds', preview: long },
  ] }, NOW);
  const rows = waitingSidebar(s, [], NOW).chats.flatMap(g => g.rows);
  assert.equal(rows.find(r => r.key === 'C0TEST1:1.1')!.sub, undefined);
  assert.equal(rows.find(r => r.key === 'C0TEST1:2.2')!.sub, 'x'.repeat(56));
})

test('queued and held chats sit in Working with their state as the meta line', () => {
  const rows = [
    { key: 'C0TEST1:1.1', place: '#ops', connector: 'slack', state: 'queued', lastSeen: NOW - 5 * MIN, topic: 'deploy the hub' },
    { key: 'C0TEST1:2.2', place: '#ops', connector: 'slack', state: 'held', lastSeen: NOW - MIN, topic: 'check the builds' },
  ]
  const { chats } = readSidebar(empty, { type: 'threads', rows }, NOW)
  assert.deepEqual(chats.map(g => [g.title, g.rows.map(r => [r.mark, r.meta])]), [['Working', [['held', 'in terminal'], ['queued', 'queued']]]])
})

test('a running job or kagelet carries the work mark', () => {
  const s = readSidebar(empty, { type: 'jobs', jobs: [{ id: 'j1', key: 'C0TEST1:1.1', paused: false, trigger: null, when: 'hourly', prompt: 'Digest', running: true }], kagelets: [{ name: 'seo', key: 'C0TEST2:2.2#side-kagelet-seo', state: 'runs', tools: [], costToday: 0, avg7: 0, running: true }] }, NOW)
  assert.deepEqual(s.jobs.map(r => r.mark), ['work'])
  assert.deepEqual(s.kagelets.map(r => r.mark), ['work'])
})

test('a waiting row carries its draft, its thread link and its time', () => {
  const rows = [{ when: new Date(NOW).toISOString(), place: '#ops', thread: 'C0TEST1:1.1', what: 'Ship it?', draft: 'Shipping Friday.', like: 'Friday works', link: 'https://x.slack.com/archives/C0TEST1/p1' }]
  const { needs } = readSidebar(empty, { type: 'waiting', rows }, NOW)
  assert.deepEqual(needs.map(r => [r.draft, r.like, r.link, r.at]), [['Shipping Friday.', 'Friday works', 'https://x.slack.com/archives/C0TEST1/p1', NOW]])
})

test('a card on a job lane resolves to the job row, so Main chat points at it', () => {
  const job: SideRow = { kind: 'job', key: 'j1', title: 'Nightly digest', sub: 'daily', mark: 'sched', meta: '', opens: ['C0TEST1:1.1#side-job-j1', 'C0TEST1:1.1'] };
  const s = { ...empty, jobs: [job] };
  const cards = [{ id: 'c9', key: 'C0TEST1:1.1#side-job-j1', tool: 'Bash', preview: 'ls', at: 3, always: false, title: 'Run the digest', place: '#ops' }];
  assert.deepEqual(waitsOf(s, [], cards).map(w => [w.headline, w.row?.kind, w.row?.key]), [['Run the digest', 'job', 'j1']]);
  assert.equal(chatKeyOf({ key: 'D9:1.1', opens: ['D9:1.1'] }, ['C1:1.1', 'D2:1.1']), 'D2:1.1');
})

test('nextWait skips the chat you are in and falls back to the oldest wait', () => {
  const s = { ...withChats(chat('C0TEST1:1.1', 'Billing fix'), chat('C0TEST2:2.2', 'Calls')) }
  const waits = waitsOf(s, [{ ...ask('C0TEST1:1.1', 'Merge it?', '#ops'), at: 10 }, { ...ask('C0TEST2:2.2', 'Deploy?', '#ops'), at: 20 }], [])
  assert.equal(nextWait(waits, rowId(s.chats[0]!.rows[0]!))?.headline, 'Deploy?')
  assert.equal(nextWait(waits)?.headline, 'Merge it?')
  assert.equal(nextWait([], 'chat:x'), undefined)
})

test('waitsOf lists every question and card oldest first, with drafts carried', () => {
  const s = withChats(chat('C0TEST1:1.1', 'Billing fix'))
  const needs = [{ ...ask('C0TEST1:1.1', 'Merge it?', '#ops'), at: 30, draft: 'Yes, merging now.' }]
  const cards = [{ id: 'c1', key: 'C0TEST1:1.1', tool: 'Bash', preview: 'gh pr merge', at: 10, always: false, title: 'Squash merge PR 9', place: '#ops' }]
  assert.deepEqual(waitsOf(s, needs, cards).map(w => [w.kind, w.headline, w.at, w.draft]), [['card', 'Squash merge PR 9', 10, undefined], ['question', 'Merge it?', 30, 'Yes, merging now.']])
})

test('a blocked check shows why it failed and clears after a clean jobs snapshot', () => {
  const job = { id: 'check', key: 'dm', prompt: 'Check deployment', when: 'daily' }
  const issue = { kind: 'probe-refused', message: 'Probe stopped.' }
  const blocked = readSidebar(empty, { type: 'jobs', jobs: [{ ...job, issue }], kagelets: [] }, NOW)
  assert.equal(blocked.jobs[0]?.mark, 'failed')
  assert.match(blocked.jobs[0]?.sub ?? '', /Probe stopped/)
  assert.equal(readSidebar(blocked, { type: 'jobs', jobs: [job], kagelets: [] }, NOW).jobs[0]?.mark, 'sched')
})

test('recent threads mix accounts by activity, keep working chats first and separate automations', async () => {
  const { recentThreads } = await import('../threads.ts')
  const thread = (key: string, at: number) => ({ key, at, title: key, kind: 'chat' as const, meta: '', mark: 'idle' as const })
  const groups = [
    { title: 'Slack', rows: [thread('old', 3), { ...thread('working', 1), mark: 'work' as const }] },
    { title: 'Mac', rows: [thread('new', 9)] },
    { title: 'Waiting', rows: [thread('question', 8)] },
    { title: 'Automations', rows: [{ ...thread('job', 12), kind: 'job' as const }] },
  ]
  assert.deepEqual(recentThreads(groups).map(r => r.key), ['working', 'new', 'old'])
})

test('follow-up counts running automations once and selects the earliest scheduled job or Kagelet', async () => {
  const { activeThreads, followUp } = await import('../threads.ts')
  const jobs = [
    { id: 'daily', next: new Date(NOW + HOUR).toISOString() },
    { id: 'busy', running: true, next: new Date(NOW + MIN).toISOString() },
    { id: 'broken', issue: { message: 'Check setup' } },
  ]
  const kagelets = [
    { name: 'paused', state: 'paused', next: NOW + MIN },
    { name: 'past', state: 'runs', next: NOW - MIN },
    { name: 'watch', state: 'runs', next: NOW + 2 * MIN },
  ]
  const side = waitingSidebar(readSidebar(empty, { type: 'jobs', jobs, kagelets }, NOW), [])
  assert.deepEqual(activeThreads(side).map(r => r.key), ['busy'])
  const panel = followUp(side, [], NOW)
  assert.equal(panel.upcoming?.key, 'watch')
  assert.equal(followUp(side, [], NOW + 3 * MIN).upcoming?.key, 'daily')
  assert.deepEqual(panel.attention.map(r => r.key), ['broken'])
  assert.deepEqual(panel.working.map(r => r.key), ['busy'])
})

const loaded = (rows: unknown[]) => readSidebar(empty, { type: 'threads', rows }, NOW)
const thread = (more: Record<string, unknown>) => ({ key: 'C1:1.1', place: '#support', connector: 'slack', state: 'quiet', lastSeen: NOW, ...more })

test('a chat row shows emoji in its title, place and preview, and search still finds it', () => {
  const side = loaded([thread({ topic: ':beetle: *Bug from s', preview: ':tada: *Fixed* snake_case_name' })])
  const row = side.chats[0]!.rows[0]!
  assert.deepEqual([row.title, row.sub, row.preview, row.typed], ['🪲 Bug from s', '#support', '🎉 Fixed snake_case_name', undefined])
  assert.deepEqual(matchRows(side, 'bug').map(r => r.title), ['🪲 Bug from s'])
  const archived = loaded([thread({ topic: ':beetle: *Bug from s', archived: NOW })]).archived[0]!
  assert.equal(archived.title, '🪲 Bug from s')
})

test('a title the owner typed keeps its marks, shows emoji and keeps what they typed for renaming', () => {
  const row = loaded([thread({ title: ':rocket: *launch* plan' })]).chats[0]!.rows[0]!
  assert.deepEqual([row.title, row.typed], ['🚀 *launch* plan', ':rocket: *launch* plan'])
  const kept = loaded([thread({ archived: NOW, title: ':rocket: go' })]).archived[0]!
  assert.deepEqual([kept.title, kept.typed], ['🚀 go', ':rocket: go'])
})

test('a place that only repeats the title stays hidden when both carry Slack marks', () => {
  const row = loaded([thread({ connector: 'mac', key: 'mac:a', place: ':bug: fix the *dialer…', topic: ':bug: fix the *dialer today' })]).chats[0]!.rows[0]!
  assert.deepEqual([row.title, row.sub], ['🐛 fix the dialer today', 'Mac'])
})

test('a question shows emoji, and its identity and the answer sent back keep the words the hub wrote', () => {
  const what = ':beetle: *Bug*: ship it?', when = new Date(NOW).toISOString()
  const side = readSidebar(empty, { type: 'waiting', rows: [{ thread: 'C1:1.1', what, when, draft: ':wave: hi', options: [':rocket: Ship', 'Hold'] }] }, NOW)
  const need = side.needs[0]!
  assert.deepEqual([need.title, need.what, need.draft, need.options], ['🪲 Bug: ship it?', what, '👋 hi', ['🚀 Ship', 'Hold']])
  assert.equal(rowId(need), `needs:C1:1.1:${what}`)
  assert.equal(waitsOf(side, side.needs, [])[0]!.id, `q:C1:1.1:${NOW}:${what}`)
})

test('automations are named without marks, and a shortcode colon does not end the name', () => {
  assert.equal(jobName(':beetle: watch the *error* log. Then post'), '🪲 watch the error log')
  const side = readSidebar(empty, { type: 'jobs', jobs: [{ id: 'j1', prompt: ':mag: check `a:b` :fire:', place: '#ops', when: 'daily' }], kagelets: [{ name: 'digest', state: 'runs', why: ':bulb: asked', result: { summary: ':white_check_mark: done', needs: ':key: a key' } }] }, NOW)
  const job = side.jobs[0]!, kagelet = side.kagelets[0]!
  assert.equal(job.title, '🔍 check a:b 🔥')
  assert.equal(jobName(':our-logo: watch the log'), ':our-logo: watch the log')
  assert.equal(job.info?.kind === 'job' && job.info.prompt, '🔍 check `a:b` 🔥')
  assert.deepEqual(kagelet.info?.kind === 'kagelet' && [kagelet.info.summary, kagelet.info.needs, kagelet.info.why], ['✅ done', '🔑 a key', '💡 asked'])
})

test('a card title shows emoji, and a command stays exactly as it will run', () => {
  assert.equal(cardQuestion({ tool: 'Bash', title: ':rocket: Deploy the site', preview: 'make deploy' }), '🚀 Deploy the site')
  assert.equal(cardQuestion({ tool: 'Bash', title: 'echo :bug:', preview: 'echo :bug:\necho done' }), 'echo :bug:')
})

test('the main chat preview shows emoji and no marks', () => {
  assert.equal(loaded([thread({ key: MAIN_CHAT, preview: ':tada: *done*' })]).pinned.preview, '🎉 done')
})

test('questions handled somewhere else come with what they were, why, and what taking them back needs', () => {
  const handled = [
    { thread: 'C0TEST1:1.1', when: '2026-12-09T08:00:00.000Z', what: 'Merge the *fix*?', place: '#ops', why: 'You replied in the thread', sure: false, handledAt: new Date(NOW - 2 * HOUR).toISOString() },
    { thread: 'mac:m1', when: '2026-12-09T07:00:00.000Z', what: 'Ship it?', why: 'The pull request was merged', sure: true, handledAt: new Date(NOW - 3 * HOUR).toISOString() },
    { thread: 'C0TEST1:3.3', what: 'no time' },
  ]
  const after = readSidebar(empty, { type: 'waiting', rows: [], handled }, NOW)
  assert.deepEqual(after.handled.map(h => [h.title, h.why, h.place]), [
    ['Merge the fix?', 'You replied in the thread, so this is probably handled', '#ops'],
    ['Ship it?', 'The pull request was merged', undefined],
  ])
  assert.deepEqual(reopenFields(after.handled[0]!), { thread: 'C0TEST1:1.1', when: '2026-12-09T08:00:00.000Z', what: 'Merge the *fix*?', action: 'reopen' })
  assert.deepEqual(readSidebar(empty, { type: 'waiting', rows: [] }, NOW).handled, [], 'a hub from before this build sends none')
})
