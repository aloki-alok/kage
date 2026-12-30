import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hubKagelets } from '../kagelets.ts'
import { kageletDeliver } from '../../runtime/kagelets/notes.ts'
import { kageletsDir, writeJob } from '../../runtime/kagelets/files.ts'
import { openLedgers, runEvents } from '../../runtime/ledger.ts'
import { openStore } from '../../runtime/store.ts'
import type { Task } from '../../core/task.ts'
import { maskSecrets } from '../../core/chat.ts'

const LINK = 'https://test.slack.com/archives/CTEST1/p1700000000123456'
const LANE = 'CTEST1:1700000000.123456#side-kagelet-posts'

test('the hub measures an objective on its clock, and each run of the kagelet reads the number, the target and the trend', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-hub-obj-'))
  const value = join(dir, 'value')
  const measure = join(dir, 'views.sh')
  writeFileSync(measure, `#!/bin/sh\necho "value: $(cat ${value})"\n`, { mode: 0o755 })
  writeFileSync(value, '320')
  writeJob(kageletsDir(dir), 'posts', `---\nthread: ${LINK}\nschedule: 0 9 * * *\ntools: WebSearch\nby: owner\nobjective: Two posts a week over 500 views\nmeasure: ${measure}\ntarget: >= 500\n---\nWrite and post.\n`)
  const ledgers = openLedgers(dir)
  const kag = hubKagelets({ hide: (s: string) => s, dir, kl: { measureMinutes: 60 }, mem: { own: join(dir, 'm1'), owner: join(dir, 'm2') }, store: openStore(':memory:'), ledgers,
    runs: runEvents(ledgers, () => 't1'), title: 'Kage', notify: async () => true, startError: () => undefined, hasSdk: () => true, runNow: () => undefined, toSession: () => 'sent', lanes: { busy: () => false, last: () => 0, cut: () => {} },
    idle: () => true, paused: () => undefined, tripwires: () => ({}) })
  const runs: string[] = []
  const deliver = kageletDeliver(kag.notes, (_key, t: Task) => { runs.push(t.content); return 'sent' }, kag.board)
  const task = { content: 'Run your job.' } as Task

  await kag.measure(0)
  deliver(LANE, task)
  assert.match(runs[0]!, /^Objective: Two posts a week over 500 views\nNumber: 320 \(target >= 500, not met\)/)
  assert.match(runs[0]!, /Run your job\.$/)

  writeFileSync(value, '640')
  await kag.measure(30 * 60_000)
  await kag.measure(61 * 60_000)
  deliver(LANE, task)
  assert.match(runs[1]!, /Number: 640 \(target >= 500, met\)\. Trend, oldest first: 320, 640/)
  assert.match(runs[1]!, /Keep working toward it, met or not/)
  deliver('CTEST1:1700000000.123456', task)
  assert.equal(runs[2], 'Run your job.')
  assert.ok(!ledgers.events(new Date(0).toISOString().slice(0, 10)).some(e => /320|640/.test(JSON.stringify(e))), 'the value reached the event log')
})

test('the owner\'s always on a held step\'s card writes one allow line into that kagelet\'s job.md, and nothing for another tool or lane', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-hub-always-'))
  writeJob(kageletsDir(dir), 'posts', `---\nthread: ${LINK}\nschedule: 0 9 * * *\ntools: all\nby: owner\n---\nDeploy staging.\n`)
  const ledgers = openLedgers(dir)
  const kag = hubKagelets({ hide: (s: string) => s, dir, kl: {}, mem: { own: join(dir, 'm1'), owner: join(dir, 'm2') }, store: openStore(':memory:'), ledgers,
    runs: runEvents(ledgers, () => 't1'), title: 'Kage', notify: async () => true, startError: () => undefined, hasSdk: () => true, runNow: () => undefined, toSession: () => 'sent', lanes: { busy: () => false, last: () => 0, cut: () => {} },
    idle: () => true, paused: () => undefined, tripwires: () => ({}) })
  const job = () => readFileSync(join(kageletsDir(dir), 'posts', 'job.md'), 'utf8')
  kag.alwaysAllow(LANE, 'mcp__x__y', { command: 'kubectl apply -f staging/web.yaml' })
  kag.alwaysAllow('CTEST1:1700000000.123456', 'Bash', { command: 'kubectl apply -f staging/web.yaml' })
  assert.doesNotMatch(job(), /allow:/)
  kag.alwaysAllow(LANE, 'Bash', { command: 'kubectl apply -f staging/web.yaml' })
  assert.match(job(), /^allow: kubectl apply -f staging\/web\.yaml$/m)
  assert.deepEqual(ledgers.events(new Date().toISOString().slice(0, 10)).filter(e => e.kind === 'held').map(e => e.detail), ['always allowed by the owner: a deploy'])
  kag.alwaysAllow(LANE, 'Bash', { command: 'kubectl apply -f staging/web.yaml' })
  assert.equal(job().match(/^allow:/gm)!.length, 1)
})

test('a people ask to a kagelet that runs only after another says when it reads the ask, and claims no run', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-hub-ask-'))
  writeJob(kageletsDir(dir), 'a', `---\nthread: ${LINK}\nschedule: 0 9 * * *\ntools: WebSearch\nby: owner\n---\nGather.\n`)
  writeJob(kageletsDir(dir), 'b', `---\nthread: ${LINK}\nafter: a\ntools: WebSearch\nby: owner\npeople: UTEST1\n---\nSummarize.\n`)
  const ledgers = openLedgers(dir)
  const kag = hubKagelets({ hide: (s: string) => s, dir, kl: {}, mem: { own: join(dir, 'm1'), owner: join(dir, 'm2') }, store: openStore(':memory:'), ledgers,
    runs: runEvents(ledgers, () => 't1'), title: 'Kage', notify: async () => true, startError: () => undefined, hasSdk: () => true, runNow: () => undefined, toSession: () => 'sent', lanes: { busy: () => false, last: () => 0, cut: () => {} },
    idle: () => true, paused: () => undefined, tripwires: () => ({}) })
  kag.sync(Date.now())
  assert.equal(kag.ask('CTEST1', '1700000000.123456', 'b', 'UTEST1', 'add the totals'), 'Noted for b. It runs after a, and reads this then.')
})

test('a kagelet owner may ask it for work in its thread, like a person on its people line', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-hub-own-'))
  writeJob(kageletsDir(dir), 'b', `---\nthread: ${LINK}\nschedule: 0 9 * * *\ntools: WebSearch\nby: owner\nowners: UTEST2\n---\nSummarize.\n`)
  const ledgers = openLedgers(dir)
  const kag = hubKagelets({ hide: (s: string) => s, dir, kl: {}, mem: { own: join(dir, 'm1'), owner: join(dir, 'm2') }, store: openStore(':memory:'), ledgers,
    runs: runEvents(ledgers, () => 't1'), title: 'Kage', notify: async () => true, startError: () => undefined, hasSdk: () => true, runNow: () => undefined, toSession: () => 'sent', lanes: { busy: () => false, last: () => 0, cut: () => {} },
    idle: () => true, paused: () => undefined, tripwires: () => ({}) })
  kag.sync(Date.now())
  assert.deepEqual(kag.peopleIn('CTEST1', '1700000000.123456'), [{ name: 'b', people: ['UTEST2'] }])
})

test('a sync grants each runnable kagelet its lane, model, allow lines and budget, and without the Agent SDK it grants none', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-hub-sync-'))
  writeJob(kageletsDir(dir), 'posts', `---\nthread: ${LINK}\nschedule: 0 9 * * *\ntools: WebSearch\nby: owner\nmodel: opus\nallow: git status\n---\nPost.\n`)
  const ledgers = openLedgers(dir)
  let sdk = true
  const kag = hubKagelets({ hide: (s: string) => s, dir, kl: { dailyUsd: 2 }, mem: { own: join(dir, 'm1'), owner: join(dir, 'm2') }, store: openStore(':memory:'), ledgers,
    runs: runEvents(ledgers, () => 't1'), title: 'Kage', notify: async () => true, startError: () => undefined, hasSdk: () => sdk, runNow: () => undefined, toSession: () => 'sent', lanes: { busy: () => false, last: () => 0, cut: () => {} },
    idle: () => true, paused: () => undefined, tripwires: () => ({}) })
  assert.equal(await kag.tell('posts', 'hi', false), 'no kagelet named "posts" runs here')
  kag.sync(Date.now())
  assert.deepEqual([...kag.lanes()], [LANE])
  assert.deepEqual(kag.grantOf(LANE), ['WebSearch'])
  assert.equal(kag.modelOf(LANE), 'opus')
  assert.deepEqual(kag.allowOf(LANE), ['git status'])
  assert.equal(kag.budgetOf(LANE), 2)
  assert.equal(kag.budgetOf('CTEST1:1700000000.123456'), undefined)
  assert.deepEqual(kag.grantOf('CTEST1:1.2#side-kagelet-gone'), [])
  assert.equal(kag.grantOf('CTEST1:1.2'), undefined)
  assert.equal(await kag.tell('posts', 'hi', false), 'told posts: its next run reads it')
  sdk = false
  kag.sync(Date.now())
  assert.deepEqual([...kag.lanes()], [])
  assert.equal(kag.modelOf(LANE), undefined)
  assert.deepEqual(kag.allowOf(LANE), [])
})

test('a kagelet past kagelets.max gets no lane, model or allow lines, and one over its daily cap pauses with a report and a waiting row', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-hub-cap-'))
  const LINK2 = 'https://test.slack.com/archives/CTEST2/p1700000000123456', LANE2 = 'CTEST2:1700000000.123456#side-kagelet-zz'
  writeJob(kageletsDir(dir), 'posts', `---\nthread: ${LINK}\nschedule: 0 9 * * *\ntools: WebSearch\nby: owner\n---\nPost.\n`)
  writeJob(kageletsDir(dir), 'zz', `---\nthread: ${LINK2}\nschedule: 0 9 * * *\ntools: WebSearch\nby: owner\nmodel: opus\nallow: git status\n---\nMore.\n`)
  const ledgers = openLedgers(dir)
  const kag = hubKagelets({ hide: (s: string) => s, dir, kl: { max: 1, dailyUsd: 1 }, mem: { own: join(dir, 'm1'), owner: join(dir, 'm2') }, store: openStore(':memory:'), ledgers,
    runs: runEvents(ledgers, () => 't1'), title: 'Kage', notify: async () => true, startError: () => undefined, hasSdk: () => true, runNow: () => undefined, toSession: () => 'sent', lanes: { busy: () => false, last: () => 0, cut: () => {} },
    idle: () => true, paused: () => undefined, tripwires: () => ({}) })
  kag.sync(Date.now())
  assert.deepEqual([...kag.lanes()], [LANE])
  assert.equal(kag.modelOf(LANE2), undefined)
  assert.deepEqual(kag.allowOf(LANE2), [])
  ledgers.add('costs', [LANE, '3', '3'])
  kag.sync(Date.now())
  assert.match(ledgers.text('reports'), /^\S+\tposts\t.*daily cap.*\tthe owner to resume it, or a higher cap$/m)
  assert.match(ledgers.text('waiting'), /\topen\tCTEST1:1700000000\.123456\t.*\tkagelet posts .*daily cap/)
})

test('the hub measures a job\'s objective on the same clock, and a removed job leaves no approval or readings behind, while a paused or swapped-out one keeps them (#818)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-hub-jobgoal-'))
  const measure = join(dir, 'stale.sh')
  writeFileSync(measure, '#!/bin/sh\necho "value: 4"\n', { mode: 0o755 })
  const store = openStore(':memory:')
  const ledgers = openLedgers(dir)
  const kag = hubKagelets({ hide: (s: string) => s, dir, kl: { measureMinutes: 60 }, mem: { own: join(dir, 'm1'), owner: join(dir, 'm2') }, store, ledgers,
    runs: runEvents(ledgers, () => 't1'), title: 'Kage', notify: async () => true, startError: () => undefined, hasSdk: () => true, runNow: () => undefined, toSession: () => 'sent', lanes: { busy: () => false, last: () => 0, cut: () => {} },
    idle: () => true, paused: () => undefined, tripwires: () => ({}) })
  const job = (id: string) => ({ id, key: 'CTEST1:1.1', cron: '0 9 * * *', prompt: 'p', recurring: true, fromOwner: true, created: 0, lastFired: 0, objective: { objective: 'No stale items', measure, target: { op: '<=' as const, n: 0 } } })
  for (const id of ['j1', 'j2', 'j3']) { store.addSchedule(job(id)); assert.equal(kag.jobGoals.approve(id, measure), undefined) }
  await kag.measure(0)
  assert.match(kag.jobGoals.board(job('j1'))!, /^Objective: No stale items\nNumber: 4 \(target <= 0, not met\)/)
  assert.deepEqual(kag.trends(0).map(t => [t.who, t.key, t.value, t.movedAt]), [['job j1', 'CTEST1:1.1', 4, 0], ['job j2', 'CTEST1:1.1', 4, 0], ['job j3', 'CTEST1:1.1', 4, 0]])
  store.removeSchedule('j1')
  store.removeSchedule('j2')
  store.removeSchedule('j3')
  store.save('paused-jobs', { j2: { job: job('j2') } })
  store.save('swapped-out', { j3: { job: job('j3') } })
  await kag.measure(61 * 60_000)
  assert.match(kag.jobGoals.board(job('j1'))!, /Number: not measured yet/)
  assert.match(kag.jobGoals.board(job('j2'))!, /Number: 4/)
  assert.match(kag.jobGoals.board(job('j3'))!, /Number: 4/)
})

test('the owner\'s hand-over runs a specialist and its report comes back to the asking chat; a scheduled kagelet run now does too', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-hub-hand-'))
  writeJob(kageletsDir(dir), 'posts', `---\nthread: ${LINK}\ntakes: customer replies to draft\ntools: WebSearch\n---\nDraft.\n`)
  const ledgers = openLedgers(dir)
  const store = openStore(':memory:')
  const CHAT = 'CTEST9:1700000001.000001'
  store.seen(CHAT, { connector: 'slack', chat: 'CTEST9', thread: '1700000001.000001', kind: 'channel' }, '#desk', 0)
  const sent: [string, Task][] = []
  const kag = hubKagelets({ hide: (s: string) => s, dir, kl: {}, mem: { own: join(dir, 'm1'), owner: join(dir, 'm2') }, store, ledgers,
    runs: runEvents(ledgers, () => 't1'), title: 'Kage', notify: async () => true, startError: () => undefined, hasSdk: () => true, runNow: () => undefined, toSession: (key, task) => { sent.push([key, task]); return 'sent' }, lanes: { busy: () => false, last: () => 0, cut: () => {} },
    idle: () => true, paused: () => undefined, tripwires: () => ({}), ask: async () => 'SEND' })
  const from = { key: CHAT, channel: 'CTEST9', thread_ts: '1700000001.000001' }
  const run = async (summary: string) => {
    const [lane, job] = sent.at(-1)!
    assert.equal(lane, LANE)
    kag.routes.reported(lane, { summary, needs: '', output: '' })
    kag.routes.ended(lane, 0, '')
    kag.routes.settle([job], true)
    kag.routes.pump(Date.now())
    await new Promise(resolve => setImmediate(resolve))
    const [key, back] = sent.at(-1)!
    assert.equal(key, CHAT)
    assert.ok(back.content.includes(`> ${summary}`))
    kag.routes.settle([back], true)
  }
  kag.sync(Date.now())
  assert.match(await kag.tell('posts', 'refund mail', false, Date.now(), from), /handed to posts.*comes back to this chat/)
  await run('drafted the refund reply')
  assert.match(await kag.tell('posts', 'another', false, Date.now(), from), /handed to posts/)
  kag.incidents.stopped(LANE, undefined)
  kag.routes.settle([sent.at(-1)![1]], false)
  kag.routes.pump(Date.now())
  assert.match(sent.at(-1)![1].content, /> failed: it was stopped/)
  kag.routes.settle([sent.at(-1)![1]], true)
  writeJob(kageletsDir(dir), 'posts', `---\nthread: ${LINK}\ntakes: customer replies to draft\npeople: U0AAA1\ntools: WebSearch\n---\nDraft.\n`)
  const asked = sent.length
  assert.equal(kag.ask('CTEST1', '1700000000.123456', 'posts', 'U0AAA1', 'draft one for me'), 'posts only takes work from Kage, so it cannot answer here.')
  assert.equal(sent.length, asked)
  assert.match(await kag.tell('posts', 'the refund', false, Date.now(), from), /handed to posts/)
  assert.doesNotMatch(sent.at(-1)![1].content, /draft one for me/)
  await run('drafted the refund answer')

  writeJob(kageletsDir(dir), 'posts', `---\nthread: ${LINK}\nschedule: 0 9 * * *\ntools: WebSearch\n---\nPost.\n`)
  kag.sync(Date.now())
  assert.equal(await kag.tell('posts', 'no hurry', false, Date.now(), from), 'told posts: its next run reads it')
  assert.match(await kag.tell('posts', 'post now', true, Date.now(), from), /handed to posts/)
  assert.match(sent.at(-1)![1].content, /> Kage, your manager: no hurry/)
  await run('posted it')
  const before = sent.length
  kag.routes.pump(Date.now())
  assert.equal(sent.length, before)
})

function handHub(dir: string, busy: () => boolean = () => false, store = openStore(':memory:'), verdict = 'SEND') {
  const ledgers = openLedgers(dir), sent: [string, Task][] = [], cut: string[] = [], asked: { model: string; prompt: string }[] = []
  const CHAT = 'CTEST9:1700000001.000001'
  store.seen(CHAT, { connector: 'slack', chat: 'CTEST9', thread: '1700000001.000001', kind: 'channel' }, '#desk', 0)
  store.seen('CTEST1:1700000000.123456', { connector: 'slack', chat: 'CTEST1', thread: '1700000000.123456', kind: 'channel' }, '#posts', 0)
  const runs = runEvents(ledgers, () => 't1')
  const kag = hubKagelets({ hide: (s: string) => s, dir, kl: {}, mem: { own: join(dir, 'm1'), owner: join(dir, 'm2') }, store, ledgers,
    runs, title: 'Kage', notify: async () => true, startError: () => undefined, hasSdk: () => true, runNow: () => undefined, toSession: (key, task) => { sent.push([key, task]); return 'sent' }, lanes: { busy, last: () => 0, cut: k => { cut.push(k) } },
    idle: () => true, paused: () => undefined, tripwires: () => ({}), ask: async a => { asked.push(a); return verdict } })
  kag.sync(0)
  return { store, kag, runs, sent, cut, asked, from: { key: CHAT, channel: 'CTEST9', thread_ts: '1700000001.000001' } }
}

test('the hub checks a specialist draft with one call to the cheap model, and its flag reaches the chat that asked', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-hub-check-'))
  writeJob(kageletsDir(dir), 'posts', `---\nthread: ${LINK}\ntakes: drafts\n---\nDraft.\n`)
  const t = handHub(dir, () => false, openStore(':memory:'), 'HOLD: a server name')
  await t.kag.tellFrom(t.from.key)('posts', 'answer the mail', false, { channel: t.from.channel, thread_ts: t.from.thread_ts })
  t.kag.routes.reported(LANE, { summary: 'drafted', needs: '', output: 'db-7 is down' })
  t.kag.routes.settle([t.sent[0]![1]], true)
  t.kag.routes.pump(Date.now())
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(t.asked.map(a => a.model), ['haiku'])
  assert.match(t.asked[0]!.prompt, /db-7 is down/)
  assert.match(t.sent.at(-1)![1].content, /read this before you use it.*a server name/)
})

test('the session that hands work over gets the result back, also after a hub restart during the result turn', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-hub-back-'))
  writeJob(kageletsDir(dir), 'posts', `---\nthread: ${LINK}\ntakes: drafts\n---\nDraft.\n`)
  const t = handHub(dir)
  await t.kag.tellFrom(t.from.key)('posts', 'a', false, { channel: t.from.channel, thread_ts: t.from.thread_ts })
  t.kag.routes.reported(LANE, { summary: 'drafted', needs: '', output: '' })
  t.kag.routes.settle([t.sent[0]![1]], true)
  t.kag.routes.pump(Date.now())
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(t.sent.at(-1)![0], t.from.key)
  const again = handHub(dir, () => false, t.store)
  again.kag.routes.replay(Date.now())
  assert.deepEqual(again.sent.map(([key, task]) => [key, task.handover?.back]), [[t.from.key, 'drafted']])
})

test('a hand-over run that errors, or that the stall check cuts, tells the asking chat why', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-hub-err-'))
  writeJob(kageletsDir(dir), 'posts', `---\nthread: ${LINK}\ntakes: drafts\n---\nDraft.\n`)
  let busy = false
  const t = handHub(dir, () => busy)
  const back = () => { t.kag.routes.settle([t.sent.at(-1)![1]], false); t.kag.routes.pump(Date.now()); return t.sent.at(-1)![1].content }
  await t.kag.tell('posts', 'a', false, Date.now(), t.from)
  t.kag.routes.ended(LANE, 0, '', Date.now(), false, 'error_during_execution')
  t.kag.routes.settle([t.sent.at(-1)![1]], true)
  t.kag.routes.pump(Date.now())
  assert.match(t.sent.at(-1)![1].content, /> failed: the run stopped with error_during_execution/)
  t.kag.routes.settle([t.sent.at(-1)![1]], true)
  await t.kag.tell('posts', 'b', false, Date.now(), t.from)
  busy = true
  t.kag.sync(Date.now() + 24 * 3600_000)
  assert.deepEqual(t.cut, [LANE])
  assert.match(back(), /> failed: it was stopped before it reported/)
})

test('a need run hands a scheduled kagelet work only when that kagelet is owed an answer', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-hub-need-'))
  writeJob(kageletsDir(dir), 'posts', `---\nthread: ${LINK}\nschedule: 0 9 * * *\n---\nPost.\n`)
  const t = handHub(dir)
  assert.match(await t.kag.tell('posts', 'hi', true), /^told posts/)
  assert.equal(t.sent.length, 0)
  await t.kag.tell('posts', 'post the news', true, Date.now(), t.from)
  t.kag.routes.reported(LANE, { summary: 'stuck', needs: 'which news', output: '' })
  t.kag.routes.settle([t.sent.at(-1)![1]], true)
  t.kag.routes.pump(Date.now())
  t.kag.routes.settle([t.sent.at(-1)![1]], true)
  t.kag.needs.add(LANE, 'posts', 'which news', Date.now())
  const need = t.sent.at(-1)![1].need!.id
  assert.match(await t.kag.tellFrom(t.from.key)('posts', 'the launch', true, undefined, need), /^handed to posts/)
  assert.match(t.sent.at(-1)![1].content, /> post the news[\s\S]*> the launch/)
})

test('only a kagelet that runs just when it is handed work may not post; a schedule or an after link lets it, and no readable file does not', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-hub-post-')), { kag } = handHub(dir), LANE = 'mac:kagelet-news#side-kagelet-news'
  const handedOnly = (head: string) => { writeJob(kageletsDir(dir), 'news', `---\nthread: kage:app/news\n${head}\n---\nWrite.\n`); return kag.handedOnly(LANE) }
  assert.equal(handedOnly('takes: drafts'), true)
  assert.equal(handedOnly('takes: drafts\nschedule: 0 9 * * *'), false)
  assert.equal(handedOnly('takes: drafts\nafter: posts'), false)
  assert.equal(handedOnly('schedule: 0 9 * * *'), false)
  writeJob(kageletsDir(dir), 'news', 'no front matter')
  assert.equal(kag.handedOnly(LANE), true)
  assert.deepEqual(['mac:kagelet-news#side-kdream-news', 'mac:kagelet-news', 'CTEST1:1700000000.123456'].map(kag.handedOnly), [false, false, false])
})

test('a kagelet lane with no readable file counts as one that takes handed work, and the file is read at the moment of asking', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-hub-own-')), clock = '---\nthread: kage:app/news\nschedule: 0 9 * * *\n---\nWatch.\n'
  writeJob(kageletsDir(dir), 'news', clock)
  const { kag } = handHub(dir), NEWS = 'mac:kagelet-news#side-kagelet-news'
  assert.equal(kag.ownFactsOnly(NEWS), false)
  writeJob(kageletsDir(dir), 'news', clock.replace('schedule', 'paused: true\nschedule'))
  assert.equal(kag.ownFactsOnly(NEWS), false)
  writeJob(kageletsDir(dir), 'news', clock.replace('schedule', 'takes: drafts\nschedule'))
  assert.equal(kag.ownFactsOnly(NEWS), true, 'before the next sync')
  writeJob(kageletsDir(dir), 'news', 'no front matter')
  assert.equal(kag.ownFactsOnly(NEWS), true)
  assert.equal(kag.ownFactsOnly('mac:kagelet-gone#side-kagelet-gone'), true)
  assert.deepEqual(['mac:kagelet-news#side-kdream-news', 'mac:kagelet-news', 'CTEST1:1700000000.123456'].map(kag.ownFactsOnly), [false, false, false])
})

test('a kagelet that lives in the app is addressed there: for handed work, for its question, and for a message', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-hub-app-'))
  writeJob(kageletsDir(dir), 'replies', '---\nthread: kage:app/replies\ntakes: drafts\n---\nDraft.\n')
  writeJob(kageletsDir(dir), 'news', '---\nthread: kage:app/news\nschedule: 0 9 * * *\n---\nWatch.\n')
  const t = handHub(dir), home = 'mac:kagelet-replies#side-kagelet-replies'
  const last = () => { const [key, task] = t.sent.at(-1)!; return [key, task.meta.channel, task.meta.thread_ts, task.origin.channel] }
  assert.deepEqual([home, 'mac:kagelet-news#side-kagelet-news', t.from.key].map(t.kag.ownFactsOnly), [true, false, false])
  await t.kag.tellFrom(t.from.key)('replies', 'a', false, { channel: t.from.channel, thread_ts: t.from.thread_ts })
  assert.deepEqual(last(), [home, 'mac', 'kagelet-replies', 'mac'])
  t.kag.needs.add(home, 'replies', 'which day', Date.now())
  assert.deepEqual(last(), ['mac:kagelet-replies', 'mac', 'kagelet-replies', 'mac'])
  t.runs.emit(home, 'tool', 'message_kagelet')
  t.kag.routes.message(home, 'news', 'look at this')
  t.kag.routes.pump(Date.now())
  assert.deepEqual(last(), ['mac:kagelet-news#side-kagelet-news', 'mac', 'kagelet-news', 'mac'])
})

test('a failed kagelet\'s last words and last report have a private value hidden before they are cut', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-hub-hide-')), value = 'one value to keep hidden', told: string[] = []
  writeJob(kageletsDir(dir), 'posts', `---\nthread: ${LINK}\ntakes: posts to write\ntools: WebSearch\nby: owner\n---\nWrite.\n`)
  const transcript = join(dir, 't.jsonl')
  writeFileSync(transcript, `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: `${'w '.repeat(52)}${value}` }] } })}\n`)
  const ledgers = openLedgers(dir)
  ledgers.add('reports', ['posts', `${'word '.repeat(58)}${value}`, ''])
  const kag = hubKagelets({ dir, kl: {}, mem: { own: join(dir, 'm1'), owner: join(dir, 'm2') }, store: openStore(':memory:'), ledgers, hide: s => s.replaceAll(value, '[secret]'),
    runs: runEvents(ledgers, () => 't1'), title: 'Kage', notify: async text => !!told.push(text), startError: () => undefined, hasSdk: () => true, runNow: () => undefined, toSession: () => 'sent', lanes: { busy: () => false, last: () => 0, cut: () => {} },
    idle: () => true, paused: () => undefined, tripwires: () => ({}) })
  kag.incidents.ended(LANE, 'boom', transcript, Date.now())
  assert.equal(told.length, 1, 'no notice')
  assert.match(told[0]!, /last words/)
  assert.match(told[0]!, /last report/)
  assert.doesNotMatch(told[0]!, /one va/)
})

test('a failed kagelet\'s last words are hidden step by step, so a half written key block and a quoted value cost nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-hub-steps-')), value = 'kept "out" of \\ sight', told: string[] = []
  writeJob(kageletsDir(dir), 'posts', `---\nthread: ${LINK}\ntakes: posts to write\ntools: WebSearch\nby: owner\n---\nWrite.\n`)
  const transcript = join(dir, 't.jsonl')
  const said = (text: string) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } })
  writeFileSync(transcript, `${said('the file opens with -----BEGIN PRIVATE KEY----- and stops')}\n${said(`rate limit hit while using ${value} today`)}\n`)
  const ledgers = openLedgers(dir)
  const hide = (s: string) => maskSecrets(s, [value])
  const kag = hubKagelets({ dir, kl: {}, mem: { own: join(dir, 'm1'), owner: join(dir, 'm2') }, store: openStore(':memory:'), ledgers, hide,
    runs: runEvents(ledgers, () => 't1'), title: 'Kage', notify: async text => !!told.push(text), startError: () => undefined, hasSdk: () => true, runNow: () => undefined, toSession: () => 'sent', lanes: { busy: () => false, last: () => 0, cut: () => {} },
    idle: () => true, paused: () => undefined, tripwires: () => ({}) })
  kag.incidents.ended(LANE, 'boom', transcript, Date.now())
  assert.match(told[0]!, /last words, as data: rate limit hit while using \[secret\] today/)
})
