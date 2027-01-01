import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Delivery } from '../../core/sessions.ts'
import type { Task } from '../../core/task.ts'
import { openStore } from '../../runtime/store.ts'
import { openTurns } from '../../runtime/open-turns.ts'
import { limitPause } from '../../runtime/limit-pause.ts'
import { lostMessages, lostRuns } from '../../runtime/lost-runs.ts'
import { asCounted, listed, postedSince } from '../../core/rerun.ts'
import { scheduler } from '../../runtime/scheduler.ts'
import { turnEnds } from '../turn-ends.ts'
import { stepsLeft } from '../app-reads.ts'
import { hubInbox, recover, sessionHandoff } from '../handoff.ts'

const NOW = 1_000_000
const KEY = 'C0TEST1:5.000'
const task = (ts: string, o: Partial<Task> = {}): Task => ({
  type: 'task', content: `Task from Sam: ${ts}`, fromOwner: false,
  meta: { channel: 'C0TEST1', thread_ts: '5.000', place: '#ops', permalink: '' }, origin: { channel: 'C0TEST1', ts }, ...o,
})
const job = (o: Partial<Task> = {}) => task('', { scheduled: true, job: 'j1', content: 'Scheduled run of job j1', ...o })
const disk = () => join(mkdtempSync(join(tmpdir(), 'kage-crash-')), 'kage.db')
const flush = () => new Promise(r => setTimeout(r, 5))
class Stop extends Error {}

function life(path: string, o: { delivery?: Delivery; dies?: 'before-send' | 'after-send' | 'in-replay' | 'hung'; known?: boolean; off?: string; closed?: boolean } = {}) {
  const store = openStore(path), turns = openTurns(store)
  const sent: Task[] = [], told: string[] = []
  const say = (_t: Task, text: string) => { told.push(text) }
  const ends = turnEnds({ hide: (s: string) => s, over: () => {}, where: t => t.meta.place, note: say, say, tellOwner: text => told.push(text), mayStop: () => false, jobRan: () => {}, handed: () => {}, wake: () => {}, posted: () => '', marks: { seen: () => {}, cut: () => {}, stopped: () => {} } })
  const lostTimers: (() => void)[] = []
  const lost = lostMessages({ store, say: text => told.push(text), soon: run => { lostTimers.push(run) } })
  const replayOf = (connector?: string) => connector === o.off && o.off ? undefined : async (source: string, payload: string) => {
    if (o.dies === 'in-replay') throw new Stop()
    if (o.dies === 'hung') await new Promise(() => {})
    handoff.toSession(KEY, task(payload))
    limits.handled(source)
  }
  const limits = limitPause({
    store, notice: say, end: () => [], scheduled: () => true, log: () => {}, tellOwner: text => told.push(text),
    replay: r => replayOf()!(r.source, r.payload), settle: (tasks, done) => { if (!done) turns.closed(tasks); retries.settled(tasks) }, redeliver: (key, t) => { handoff.toSession(key, t) }, handed: t => handoff.handed(t), stop: t => ends.cut([t], 'limit'),
  })
  const handoff = sessionHandoff({
    closedTo: () => !!o.closed, busy: () => false, limits, noteTrust: () => {}, rotate: (_key, t) => t, tracked: () => true, turns, started: () => {}, removeJob: id => { store.removeSchedule(id) },
    dispatch: (key, t) => {
      if (o.dies === 'before-send') throw new Stop()
      const delivery = o.delivery ?? 'sent'
      if (delivery === 'sent') { sent.push(t); handoff.sent(key, t) }
      if (o.dies === 'after-send') throw new Stop()
      return delivery
    },
  })
  const hear = (ts: string) => {
    store.take(`slack:C0TEST1:${ts}`, 'slack', ts, NOW)
    handoff.toSession(KEY, task(ts))
    limits.handled(`slack:C0TEST1:${ts}`)
  }
  const retries = lostRuns({ store, scheduled: () => true, redeliver: (key, t) => handoff.toSession(key, t), gone: t => { told.push(`gone ${t.job ?? t.origin.ts}`) }, log: () => {} })
  const boot = async (during?: () => void, now = NOW + 1000) => {
    limits.restore()
    await new Promise(r => setTimeout(r, 2))
    const started = Date.now()
    during?.()
    recover({ started, store, turns, limits, retries, ends, lost, replayOf, send: handoff.toSession, known: () => o.known ?? true, now, note: (_, t, since) => listed(postedSince('', t, since)) })
    await flush()
  }
  return { store, turns, limits, ends, handoff, retries, lost, lostTimers, sent, told, hear, boot }
}

const dies = (run: () => void) => assert.throws(run, Stop)
const texts = (sent: Task[]) => sent.map(t => t.content)

test('stopped after the message was saved and before a session had it: it runs again by itself, once', async () => {
  const path = disk()
  dies(() => life(path, { dies: 'before-send' }).hear('6.000'))
  const second = life(path)
  await second.boot()
  assert.deepEqual([texts(second.sent), second.told], [['Task from Sam: 6.000'], []])
})

test('a message that stops the hub every time runs again once at most', async () => {
  const path = disk()
  dies(() => life(path, { dies: 'before-send' }).hear('6.000'))
  await life(path, { dies: 'before-send' }).boot()
  const third = life(path)
  await third.boot()
  assert.deepEqual(third.sent, [])
})

test('stopped while the message waited for a slot: it runs again from its saved payload, with no "send it again"', async () => {
  const path = disk()
  life(path, { delivery: 'queued' }).hear('6.000')
  const second = life(path)
  await second.boot()
  assert.deepEqual([texts(second.sent), second.told], [['Task from Sam: 6.000'], []])
})

test('stopped while it waited, and stopped again before the replay ran: the person is told', async () => {
  const path = disk()
  life(path, { delivery: 'queued' }).hear('6.000')
  await life(path, { delivery: 'queued' }).boot()
  const third = life(path)
  await third.boot()
  assert.deepEqual(third.sent, [])
  assert.match(third.told[0]!, /restarted before I read it/)
})

const answered = (l: ReturnType<typeof life>) => l.turns.reached([{ ...l.sent[0]!, reached: 'claude' }])

test('stopped after Claude answered: the session resumes once with the warning, then the person is told', async () => {
  const path = disk(), first = life(path)
  first.hear('6.000')
  answered(first)
  const second = life(path)
  await second.boot()
  assert.equal(second.sent.length, 1)
  assert.match(second.sent[0]!.content, /^You were cut off by a restart/)
  const third = life(path)
  await third.boot()
  assert.deepEqual(third.sent, [])
  assert.match(third.told[0]!, /restarted while I was working/)
})

test('stopped between holding a message for the limit and closing its turn: it waits for the reset and runs once', async () => {
  const path = disk(), first = life(path)
  first.hear('6.000')
  first.turns.closed = () => { throw new Stop() }
  const limit = { kind: 'rate_limit' as const, until: NOW + 60_000 }
  dies(() => first.limits.turn(KEY, [first.sent[0]!], limit, NOW))
  const second = life(path)
  await second.boot()
  assert.deepEqual([second.sent, second.told], [[], []])
  await second.limits.tick(limit.until)
  await flush()
  assert.deepEqual(texts(second.sent), ['Task from Sam: 6.000'])
})

test('stopped after the pause let a message go and before its replay arrived: the next start runs it', async () => {
  const path = disk(), first = life(path)
  first.hear('6.000')
  first.limits.turn(KEY, [first.sent[0]!], { kind: 'rate_limit', until: NOW + 60_000 }, NOW)
  first.store.release('slack:C0TEST1:6.000', NOW + 500)
  const second = life(path)
  await second.boot()
  assert.deepEqual(texts(second.sent), ['Task from Sam: 6.000'])
})

test('stopped after the pause redelivered a kept run and before it forgot it: the run happens once', async () => {
  const path = disk(), first = life(path)
  first.limits.turn(KEY, [job()], { kind: 'rate_limit', until: NOW + 60_000 }, NOW)
  first.turns.opened(KEY, job(), NOW)
  const second = life(path)
  await second.boot()
  assert.deepEqual(second.sent, [])
  await second.limits.tick(NOW + 60_000)
  assert.deepEqual(texts(second.sent), ['Scheduled run of job j1'])
})

test('a step the owner approved in an app chat outlives the turn that asked, and a stop before Claude reads it', async () => {
  const path = disk(), one = life(path)
  const asked = task('', { id: 'm1', meta: { channel: 'mac', thread_ts: 'chat', place: 'app', permalink: '' }, origin: { channel: 'mac', ts: '' } })
  one.handoff.toSession('mac:chat', asked)
  one.handoff.answered('mac:chat', { ...asked, content: 'Approval answer: The owner said yes to the card for Bash.' })
  one.turns.closed([asked])
  assert.equal(one.turns.left().length, 1)
  const two = life(path)
  await two.boot()
  assert.deepEqual(texts(two.sent), ['Approval answer: The owner said yes to the card for Bash.'])
})

const SAID_YES = ['Approval answer: The owner said yes to the card for Bash.', 'Approval answer: The owner said no to the card for Write.']
const inApp: Partial<Task> = { id: 'm1', meta: { channel: 'mac', thread_ts: 'chat', place: 'app', permalink: '' }, origin: { channel: 'mac', ts: '' } }
const ASKED = { 'a scheduled job': () => job(), 'a Slack message': () => task('6.000'), 'an app chat': () => task('', inApp) }

for (const [from, asked] of Object.entries(ASKED)) test(`two steps of ${from} that the owner answered both outlive the turn that asked and a restart`, async () => {
  const path = disk(), one = life(path)
  one.handoff.toSession(KEY, asked())
  for (const content of SAID_YES) one.handoff.answered(KEY, { ...asked(), content })
  one.turns.closed([one.sent[0]!])
  const two = life(path)
  await two.boot()
  assert.deepEqual(texts(two.sent), SAID_YES)
})

for (const [from, asked] of Object.entries(ASKED)) test(`two answered steps of ${from} that hit the usage limit both run after it, with a restart in between`, async () => {
  const path = disk(), one = life(path)
  one.store.take('slack:C0TEST1:6.000', 'slack', '6.000', NOW)
  for (const content of SAID_YES) one.handoff.answered(KEY, { ...asked(), content })
  const until = NOW + 60_000
  one.limits.turn(KEY, one.sent, { kind: 'rate_limit', until }, NOW)
  assert.deepEqual(one.store.held(), [], 'the message that asked is not run again in place of the answer')
  one.store.handled('slack:C0TEST1:6.000')
  const two = life(path)
  await two.boot()
  assert.deepEqual(two.sent, [])
  await two.limits.tick(until)
  await flush()
  assert.deepEqual(texts(two.sent), SAID_YES)
})

const yesTo = (asked: Task, content = SAID_YES[0]!) => ({ ...asked, content })
const everyDay = (l: ReturnType<typeof life>) => l.store.addSchedule({ id: 'j1', key: KEY, cron: '0 9 * * *', prompt: 'check', recurring: true, fromOwner: true, created: 1, lastFired: 1 })

test('a stop right after the owner answers and before a session has the answer: it still runs', async () => {
  const path = disk()
  dies(() => life(path, { dies: 'before-send' }).handoff.answered(KEY, yesTo(job())))
  const two = life(path)
  await two.boot()
  assert.deepEqual(texts(two.sent), [SAID_YES[0]])
})

test('an answer that no session takes is handed back and not kept', () => {
  const one = life(disk(), { delivery: 'failed' })
  assert.equal(one.handoff.answered(KEY, yesTo(job())).length, 1)
  assert.deepEqual(one.turns.left(), [])
})

test('an approved step that runs again after a restart does not count as the next run of its job', async () => {
  const path = disk(), one = life(path)
  everyDay(one)
  one.handoff.answered(KEY, yesTo(job()))
  const two = life(path)
  await two.boot()
  assert.deepEqual(texts(two.sent), [SAID_YES[0]])
  assert.equal(two.store.schedules()[0]!.lastFired, 1)
})

test('an approved step that waits for both the limit and a retry runs once', async () => {
  const path = disk(), one = life(path), until = NOW + 60_000
  one.handoff.answered(KEY, yesTo(job()))
  const step = one.sent[0]!
  one.limits.turn(KEY, [step], { kind: 'rate_limit', until }, NOW)
  one.limits.turn(KEY, [step], { kind: 'rate_limit', until }, NOW)
  const two = life(path)
  await two.boot()
  await two.limits.tick(until)
  assert.deepEqual(texts(two.sent), [SAID_YES[0]])
})

test('an answered step counts as left until it has run: while it runs, in a pause and before a retry, and other work never counts', () => {
  const l = life(disk()), until = NOW + 60_000
  l.handoff.toSession('C0TEST2:1.000', task('7.000'))
  l.retries.add('C0TEST2:1.000', [job()], NOW)
  assert.deepEqual(stepsLeft(l.store), [])
  l.handoff.answered(KEY, yesTo(job()))
  const step = l.sent.at(-1)!
  assert.deepEqual(stepsLeft(l.store), [KEY])
  l.turns.closed([step])
  assert.deepEqual(stepsLeft(l.store), [])
  l.retries.add(KEY, [step], NOW)
  assert.deepEqual(stepsLeft(l.store), [KEY])
  l.retries.settled([step])
  l.limits.turn(KEY, [step], { kind: 'rate_limit', until }, NOW)
  assert.deepEqual(stepsLeft(l.store), [KEY])
})

test('stopped between holding an approved step for the limit and closing its turn: it runs once', async () => {
  const path = disk(), one = life(path), until = NOW + 60_000
  one.handoff.answered(KEY, yesTo(job()))
  one.turns.closed = () => { throw new Stop() }
  dies(() => one.limits.turn(KEY, [one.sent[0]!], { kind: 'rate_limit', until }, NOW))
  const two = life(path)
  await two.boot()
  assert.deepEqual(two.sent, [])
  await two.limits.tick(until)
  assert.deepEqual(texts(two.sent), [SAID_YES[0]])
})

test('a chat that is stopped in a pause drops the approved step of its job, and keeps the job', () => {
  const one = life(disk())
  one.handoff.answered(KEY, yesTo(job()))
  one.limits.turn(KEY, [one.sent[0]!, job()], { kind: 'rate_limit', until: NOW + 60_000 }, NOW)
  assert.deepEqual(texts(one.limits.drop(KEY)), [SAID_YES[0]])
  assert.deepEqual(one.limits.paused(NOW)?.held, 1)
})

test('a retried step is no longer left once it went out, also when its retry came from an older version or failed', () => {
  const MIN = 60_000, old = task('', { ...inApp, ownerAnswer: true, id: 'u1', content: SAID_YES[0]! })
  const sent = life(disk())
  sent.store.save('lost-runs', { u1: { key: 'mac:chat', task: old, since: NOW, tries: 1, touched: NOW, at: NOW + 5 * MIN } })
  assert.deepEqual(stepsLeft(sent.store), ['mac:chat'])
  sent.retries.tick(NOW + 5 * MIN)
  assert.equal(sent.sent.length, 1)
  sent.turns.closed(sent.sent)
  sent.retries.settled(sent.sent)
  assert.deepEqual(stepsLeft(sent.store), [])
  const failed = life(disk(), { delivery: 'failed' })
  failed.retries.add(KEY, [{ ...job(), ownerAnswer: true, id: 'u2' }], NOW)
  failed.retries.tick(NOW + 5 * MIN)
  assert.deepEqual(stepsLeft(failed.store), [])
})

test('an answer in a closed chat does not stay as a step that is left', () => {
  const l = life(disk(), { closed: true })
  l.handoff.answered(KEY, yesTo(job()))
  assert.deepEqual([l.sent, stepsLeft(l.store)], [[], []])
})

test('a step approved before an update, kept under its old name, runs once and is closed', async () => {
  const path = disk(), one = life(path), old = task('', { ...inApp, ownerAnswer: true, id: 'u1', content: '' })
  one.store.save('open-turns', { 'app:chat:u1': { key: KEY, at: NOW, sent: true, unread: true, text: SAID_YES[0], task: old }, 'once:j1': { key: KEY, at: NOW, sent: true, unread: true, text: SAID_YES[1], task: job({ once: true, ownerAnswer: true, content: '' }) } })
  const two = life(path)
  await two.boot()
  assert.deepEqual(texts(two.sent), SAID_YES)
  two.turns.closed(two.sent)
  assert.deepEqual(two.turns.left(), [])
})

test('a recurring job and an app message that never reached a session run again with their own words', async () => {
  const app = task('', { content: 'typed in the app', fromOwner: true, meta: { channel: 'mac', thread_ts: 'm1', place: 'the app', permalink: '' }, origin: { channel: 'mac', ts: '' } })
  for (const unread of [job(), app]) {
    const path = disk()
    life(path, { delivery: 'queued' }).handoff.toSession(KEY, { ...unread })
    const second = life(path)
    await second.boot()
    assert.deepEqual([texts(second.sent), second.told], [[unread.content], []])
  }
})

test('a one-time job that never reached a session is left to its schedule, and one that did is not fired again', async () => {
  const once = () => job({ job: 'r1', once: true, due: true })
  const stored = (l: ReturnType<typeof life>) => l.store.addSchedule({ id: 'r1', key: KEY, cron: '0 9 1 1 *', prompt: 'remind', recurring: false, fromOwner: true, created: 1, lastFired: 0 })
  const waiting = disk(), first = life(waiting, { delivery: 'queued' })
  stored(first)
  first.handoff.toSession(KEY, once())
  const second = life(waiting)
  await second.boot()
  assert.deepEqual([second.sent, second.told, second.store.schedules().map(s => s.id)], [[], [], ['r1']])
  const handed = disk(), third = life(handed)
  stored(third)
  third.handoff.toSession(KEY, once())
  answered(third)
  assert.deepEqual(third.store.schedules(), [])
  const fourth = life(handed)
  await fourth.boot()
  assert.match(fourth.sent[0]!.content, /^You were cut off by a restart/)
})

test('stopped after the answer and before the turn was closed: it resumes once and says to check what ran', async () => {
  const path = disk(), first = life(path)
  first.hear('6.000')
  first.limits.turn(KEY, [first.sent[0]!], undefined, NOW, true)
  const second = life(path)
  await second.boot()
  assert.match(second.sent[0]!.content, /Check what already ran/)
})

test('a row the released version wrote still loads: an unread one with no payload is cut, a sent one resumes', async () => {
  const path = disk(), first = life(path)
  first.store.save('open-turns', {
    'slack:C0TEST1:6.000': { key: KEY, at: NOW, sent: true, task: task('6.000', { content: '' }) },
    'slack:C0TEST1:7.000': { key: KEY, at: NOW, task: task('7.000', { content: '' }) },
  })
  const second = life(path)
  await second.boot()
  assert.equal(second.sent.length, 1)
  assert.match(second.told[0]!, /restarted before I read it/)
})

test('a message older than the replay window that no turn holds ends in one notice, never in silence', async () => {
  const path = disk(), first = life(path)
  first.store.take('slack:C0TEST1:6.000', 'slack', '6.000', NOW - 3600_000)
  const second = life(path)
  await second.boot()
  second.lostTimers.forEach(run => run())
  const third = life(path)
  await third.boot()
  third.lostTimers.forEach(run => run())
  assert.deepEqual([second.sent, second.told.length, third.told], [[], 1, []])
  assert.match(second.told[0]!, /Slack, <#C0TEST1>/)
})

test('a replay that fails, and a connector that is off, end in a notice too', async () => {
  const path = disk(), first = life(path)
  first.store.take('slack:C0TEST1:6.000', 'slack', '6.000', NOW)
  first.store.take('sms:SM1', 'sms', '{}', NOW)
  const second = life(path, { dies: 'in-replay', off: 'sms' })
  await second.boot()
  second.lostTimers.forEach(run => run())
  assert.equal(second.told.length, 1)
  assert.match(second.told[0]!, /did not act on 2 messages/)
})

test("stopped while a dead process's task was being handed back: the next start still has it, once", async () => {
  const path = disk(), how: Parameters<typeof life>[1] = {}, first = life(path, how)
  first.hear('6.000')
  answered(first)
  how.dies = 'before-send'
  dies(() => first.handoff.handBack(KEY, [asCounted(first.sent[0]!, 'NOTE')]))
  const second = life(path)
  await second.boot()
  assert.equal(second.sent.length, 1)
  const third = life(path)
  await third.boot()
  assert.deepEqual(third.sent, [])
  assert.match(third.told[0]!, /restarted while I was working/)
})

test('stopped after the pause let an old held message go and before it replayed: the next start still runs it', async () => {
  const path = disk(), first = life(path)
  first.store.take('slack:C0TEST1:6.000', 'slack', '6.000', NOW - 3600_000)
  first.handoff.toSession(KEY, task('6.000'))
  first.limits.turn(KEY, [first.sent[0]!], { kind: 'rate_limit', until: NOW + 60_000 }, NOW)
  const second = life(path, { dies: 'hung' })
  second.limits.restore()
  void second.limits.tick(NOW + 60_000)
  await flush()
  const third = life(path)
  await third.boot()
  assert.deepEqual([texts(third.sent), third.told], [['Task from Sam: 6.000'], []])
})

test('a run already waiting to try Claude again is not also resumed by the next start', async () => {
  const path = disk(), first = life(path)
  first.hear('6.000')
  first.retries.add(KEY, [first.sent[0]!], NOW)
  const second = life(path)
  await second.boot()
  assert.deepEqual([second.sent, second.told], [[], []])
  second.retries.tick(NOW + 5 * 60_000)
  assert.equal(second.sent.length, 1)
})

test('a retry that went out and met a restart is told, and is not left waiting for ever', async () => {
  const path = disk(), first = life(path)
  first.hear('6.000')
  first.retries.add(KEY, [first.sent[0]!], NOW)
  first.turns.closed([first.sent[0]!])
  first.retries.tick(NOW + 5 * 60_000)
  const second = life(path)
  await second.boot()
  assert.deepEqual([second.sent, second.told.length], [[], 1])
  assert.equal(second.store.load('lost-runs'), undefined)
})

test('a run the pause kept, which stops the hub each time it goes out, goes out twice and is then told', async () => {
  const path = disk(), first = life(path)
  const app = task('', { content: 'typed in the app', fromOwner: true, meta: { channel: 'mac', thread_ts: 'm1', place: 'the app', permalink: '' }, origin: { channel: 'mac', ts: '' } })
  first.limits.turn(KEY, [app], { kind: 'rate_limit', until: NOW + 60_000 }, NOW)
  const starts: number[] = []
  for (let n = 0; n < 2; n++) {
    const again = life(path, { dies: 'before-send' })
    again.limits.restore()
    await again.limits.tick(NOW + 60_000).then(() => {}, () => { starts.push(n) })
  }
  const last = life(path)
  last.limits.restore()
  await last.limits.tick(NOW + 60_000)
  assert.deepEqual([starts, last.sent, last.told.length], [[0, 1], [], 1])
  const after = life(path)
  after.limits.restore()
  await after.limits.tick(NOW + 60_000)
  assert.deepEqual([after.sent, after.told], [[], []])
})

test('a lost run that stops the hub each time it goes out goes out twice and is then told', async () => {
  const path = disk()
  life(path).retries.add(KEY, [job()], NOW)
  const starts: number[] = []
  for (let n = 0; n < 2; n++) {
    try { life(path, { dies: 'before-send' }).retries.tick(NOW + 5 * 60_000) } catch { starts.push(n) }
  }
  const last = life(path)
  last.retries.tick(NOW + 5 * 60_000)
  assert.deepEqual([starts, last.sent, last.told.length], [[0, 1], [], 1])
})

test('a message the session never read runs again with its own words, not with a warning', async () => {
  const path = disk(), first = life(path)
  first.hear('6.000')
  const second = life(path)
  await second.boot()
  assert.deepEqual([texts(second.sent), second.told], [['Task from Sam: 6.000'], []])
})

const fromApp = () => task('', { content: 'From the owner, typed in the Kage app: post the note', fromOwner: true, meta: { channel: 'mac', thread_ts: 'm1', place: 'the app', permalink: '' }, origin: { channel: 'mac', ts: '' } })
const over = (l: ReturnType<typeof life>, t: Task) => { l.turns.closed([t]); l.ends.ended([t]); l.retries.settled([t]) }

test('an app message that a dead process handed back and that ended well is not run a third time', async () => {
  const path = disk(), first = life(path)
  first.handoff.toSession(KEY, fromApp())
  first.turns.reached([{ ...first.sent[0]!, reached: 'tools' }])
  first.handoff.handBack(KEY, [asCounted({ ...first.sent[0]!, reached: 'tools' }, 'NOTE')])
  over(first, first.sent[1]!)
  const second = life(path)
  await second.boot()
  assert.deepEqual([second.sent, second.told], [[], []])
})

test('an app message resumed after a restart that ends well is not called unfinished at the next one', async () => {
  const path = disk(), first = life(path)
  first.handoff.toSession(KEY, fromApp())
  first.turns.reached([{ ...first.sent[0]!, reached: 'claude' }])
  const second = life(path)
  await second.boot()
  assert.equal(second.sent.length, 1)
  over(second, second.sent[0]!)
  const third = life(path)
  await third.boot()
  assert.deepEqual([third.sent, third.told], [[], []])
})

test('the same words typed twice in one app chat are two tasks', () => {
  const l = life(disk())
  l.handoff.toSession(KEY, fromApp())
  l.handoff.toSession(KEY, fromApp())
  assert.equal(l.turns.left().length, 2)
})

test('a row the earlier code wrote for an app message closes after it is resumed', async () => {
  const path = disk(), first = life(path)
  const old = fromApp()
  first.store.save('open-turns', { 'app:m1:0123456789abcdef': { key: KEY, at: NOW, sent: true, task: { ...old, content: '' } } })
  const second = life(path)
  await second.boot()
  assert.equal(second.sent.length, 1)
  over(second, second.sent[0]!)
  assert.deepEqual(second.turns.left(), [])
})

test('a lost retry that the usage limit takes over leaves the retry list: the pause owns it', async () => {
  const limit = { kind: 'rate_limit' as const, until: NOW + 3600_000 }
  const stopped = life(disk())
  stopped.retries.add(KEY, [job()], NOW)
  stopped.retries.tick(NOW + 5 * 60_000)
  stopped.limits.turn(KEY, [stopped.sent[0]!], limit, NOW)
  assert.equal(stopped.store.load('lost-runs'), undefined)
  const held = life(disk())
  held.retries.add(KEY, [job()], NOW)
  held.limits.turn(KEY, [], { ...limit, until: Date.now() + 3600_000 }, Date.now())
  held.retries.tick(NOW + 5 * 60_000)
  assert.equal(held.store.load('lost-runs'), undefined)
  assert.equal(held.limits.paused()!.held, 1)
})

test('a card answered later starts a fresh run, not a rerun of the task that asked', () => {
  const l = life(disk())
  l.handoff.answered(KEY, job({ reached: 'tools', resumed: true, since: 5 }))
  assert.deepEqual([l.sent[0]!.reached, l.sent[0]!.resumed, l.sent[0]!.since! > 5], [undefined, undefined, true])
})

test('the inbox a connector gets says a message whose handler threw, and keeps one the pause holds', () => {
  const l = life(disk())
  const inbox = hubInbox(l.store, source => l.limits.handled(source), l.lost)
  inbox.take('slack:C0TEST1:9.000', 'slack', '9.000')
  inbox.failed('slack:C0TEST1:9.000')
  l.lostTimers.forEach(run => run())
  assert.match(l.told[0]!, /Slack, <#C0TEST1>/)
  assert.equal(inbox.has('slack:C0TEST1:9.000'), true)
})

test('an app message whose second run also dies is told, not dropped', () => {
  const l = life(disk())
  l.handoff.toSession(KEY, fromApp())
  l.ends.cut([asCounted({ ...l.sent[0]!, reached: 'tools' }, 'NOTE')], 'failed')
  assert.equal(l.told.length, 1)
})

test('a task handed back during a pause is owned by the pause alone', () => {
  const l = life(disk())
  l.handoff.toSession(KEY, job())
  l.limits.turn(KEY, [], { kind: 'rate_limit', until: Date.now() + 3600_000 }, Date.now())
  l.handoff.handBack(KEY, [asCounted({ ...l.sent[0]!, reached: 'tools' }, 'NOTE')])
  assert.deepEqual([l.turns.left(), l.limits.paused()!.held], [[], 1])
})

test('a rerun the usage limit stops before Claude reads it keeps its note when the pause lets it go', async () => {
  const l = life(disk())
  l.hear('6.000')
  l.handoff.handBack(KEY, [asCounted({ ...l.sent[0]!, reached: 'tools' }, 'NOTE')])
  l.limits.turn(KEY, [l.sent[1]!], { kind: 'rate_limit', until: Date.now() + 3600_000 }, Date.now())
  await l.limits.tick(Date.now() + 7200_000)
  assert.deepEqual(texts(l.sent.slice(2)), ['Task from Sam: 6.000\n\nNOTE'])
})

test('a message that arrives while Kage starts runs once, and the one left from before still runs', async () => {
  const path = disk(), late = Date.now() + 60_000
  dies(() => life(path, { dies: 'before-send' }).hear('6.000'))
  const second = life(path)
  await second.boot(() => {
    second.store.take('slack:C0TEST1:8.000', 'slack', '8.000', late)
    second.store.take('slack:C0TEST1:7.000', 'slack', '7.000', late)
    second.handoff.toSession(KEY, task('7.000'))
    second.handoff.toSession('mac:chat1', task('', { content: 'from the app', meta: { channel: 'mac', thread_ts: 'chat1', place: 'app', permalink: '' }, origin: { channel: 'mac', ts: '' } }))
  })
  assert.deepEqual(texts(second.sent).sort(), ['Task from Sam: 6.000', 'Task from Sam: 7.000', 'from the app'])
  assert.ok(second.store.raw('slack:C0TEST1:8.000'))
})

const MINUTE = 60_000
type Life = ReturnType<typeof life>
function everyMinute(l: Life) {
  l.store.seen(KEY, { connector: 'slack', chat: 'C0TEST1', thread: '5.000', kind: 'channel' }, '#ops', 0)
  l.store.addSchedule({ id: 'j1', key: KEY, cron: '* * * * *', prompt: 'check', recurring: true, fromOwner: false, created: 1, lastFired: Date.now() - 10 * MINUTE })
}
const tick = (l: Life) => scheduler({
  store: l.store, deliver: l.handoff.toSession, failed: () => {}, ready: () => 'ready', trusted: () => false, hide: s => s,
  job: { end: () => {}, freshEvery: () => 20, carryCount: () => 0, carryChars: () => 0, laneDefault: () => false, posted: () => '', project: tmpdir() },
}).tick(Date.now())

test('a repeating job cut off by a restart and due again while Kage starts runs once, whichever comes first', async () => {
  for (const reached of ['claude', undefined] as const) {
    for (const dueFirst of [false, true]) {
      const path = disk(), first = life(path)
      everyMinute(first)
      first.handoff.toSession(KEY, job())
      if (reached) first.turns.reached([{ ...first.sent[0]!, reached }])
      const second = life(path)
      await second.boot(dueFirst ? () => tick(second) : undefined, Date.now())
      if (!dueFirst) tick(second)
      assert.equal(second.sent.length, 1, `reached ${reached}, due first ${dueFirst}`)
      assert.equal(second.turns.left().length, 1)
    }
  }
})

test('a repeating job whose cut run cannot be run again still runs when it is due', async () => {
  const path = disk(), first = life(path)
  everyMinute(first)
  first.handoff.toSession(KEY, job({ reached: 'claude', resumed: true }))
  const second = life(path)
  await second.boot()
  assert.deepEqual(second.sent, [])
  tick(second)
  assert.equal(second.sent.length, 1)
})

test('a repeating job whose rerun could not be delivered is still due', async () => {
  const path = disk(), first = life(path)
  everyMinute(first)
  first.handoff.toSession(KEY, job())
  first.turns.reached([{ ...first.sent[0]!, reached: 'claude' }])
  const due = first.store.schedules()[0]!.lastFired
  const second = life(path, { delivery: 'failed' })
  await second.boot(undefined, Date.now())
  assert.equal(second.store.schedules()[0]!.lastFired, due)
})

const trigger = { kind: 'probe' as const, probe: { command: 'true', expect: 'change' as const } }
function cutRun(cron: string, extra: object = {}) {
  const path = disk(), first = life(path)
  first.store.seen(KEY, { connector: 'slack', chat: 'C0TEST1', thread: '5.000', kind: 'channel' }, '#ops', 0)
  first.store.addSchedule({ id: 'j1', key: KEY, cron, prompt: 'check', recurring: true, fromOwner: false, created: 1, lastFired: 5, ...extra })
  first.handoff.toSession(KEY, job())
  first.turns.reached([{ ...first.sent[0]!, reached: 'claude' }])
  return path
}
const lastFired = (l: Life) => l.store.schedules()[0]!.lastFired

test('a cut probe wake runs again though its probe started meanwhile, and leaves the next check due', async () => {
  const second = life(cutRun('* * * * *', { trigger }))
  await second.boot(() => second.store.fired('j1', Date.now()), Date.now())
  assert.equal(second.sent.length, 1)
  const third = life(cutRun('* * * * *', { trigger }))
  await third.boot(undefined, Date.now())
  assert.deepEqual([third.sent.length, lastFired(third)], [1, 5])
})

test('a cut event wake is not dropped when a new event arrives during the start', async () => {
  const second = life(cutRun('@event'))
  await second.boot(() => { second.store.fired('j1', Date.now()); second.handoff.toSession(KEY, job()) }, Date.now())
  assert.equal(second.sent.length, 2)
  assert.match(second.sent[1]!.content, /^You were cut off/)
})

test('a cut run still runs when the schedule marked the job fired and handed nothing over', async () => {
  const second = life(cutRun('* * * * *'))
  await second.boot(() => second.store.fired('j1', Date.now()), Date.now())
  assert.equal(second.sent.length, 1)
})

test('a cut app check counts as the due one, unless its own retry is still owed', async () => {
  const plain = life(cutRun('* * * * *', { appReply: true }))
  await plain.boot(undefined, Date.now())
  assert.ok(lastFired(plain) > 5)
  const path = cutRun('* * * * *', { appReply: true })
  const owed = life(path)
  owed.store.setJobState('j1', { fails: 0, appRetry: { attempts: 1, after: 1 } })
  await owed.boot(undefined, Date.now())
  assert.deepEqual([owed.sent.length, lastFired(owed)], [1, 5])
})
