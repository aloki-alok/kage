import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { STOP_REFUSED, OWN_TURN_STOPPED } from '../../core/board.ts'
import { sessionKey, type Conversation, type Lane } from '../../core/conversations.ts'
import { Dispatcher, type Delivery } from '../../core/sessions.ts'
import type { Schedule } from '../../core/cron.ts'
import type { Task } from '../../core/task.ts'
import { kageletIncidents } from '../../runtime/kagelets/incidents.ts'
import { runEvents } from '../../runtime/ledger.ts'
import { limitPause } from '../../runtime/limit-pause.ts'
import { lostRuns } from '../../runtime/lost-runs.ts'
import type { ToSession } from '../../runtime/protocol.ts'
import { stallWatch } from '../../runtime/stalls.ts'
import { openStore } from '../../runtime/store.ts'
import { threadControl } from '../thread-control.ts'

const OWNER = 'U0OWNER0001', MATE = 'U0MATE00001', OTHER = 'U0OTHER0001'
const thread = (ts: string): Conversation => ({ connector: 'slack', chat: 'C0TEST1', kind: 'channel', thread: ts })
const KEY = sessionKey(thread('1.1'))
const LANE = `${KEY}#side-1` as const

function task(by: string, o: Partial<Task> = {}): Task {
  const fromOwner = by === OWNER
  return { type: 'task', content: `${by} asks`, fromOwner, from: by, meta: { channel: 'C0TEST1', thread_ts: '1.1', place: '#test', permalink: '' }, origin: { channel: 'C0TEST1', ts: '1.1', thread: '1.1' }, ...o }
}

type World = { saved?: Record<string, string>; deliverAs?: Delivery; only?: string; interrupts?: boolean; asleep?: number; startFails?: boolean; transcriptTopic?: string; jobs?: Schedule[] }

const PRIVATE = 'the private value'
const job = (prompt: string): Schedule => ({ id: 'j1', key: KEY, cron: '0 9 * * *', prompt, recurring: true, fromOwner: true, created: 0, lastFired: 0 })

function world(w: World = {}) {
  const store = openStore(join(mkdtempSync(join(tmpdir(), 'kage-control-')), 'kage.db'))
  const busy = new Set<string>(), said: string[] = [], marked: Task[] = [], cut: [string, Task[]][] = [], taken: [Task, boolean][] = [], handed: Task[] = [], sent: Task[] = [], steps: string[] = [], incidentLines: string[] = []
  const d = new Dispatcher<ToSession>({ start: () => { if (w.startFails) throw new Error('no claude') }, stop: () => {}, lastActivity: () => 0, busy: key => busy.has(key) }, { max: 9, idleMs: 60_000, connectMs: 60_000, evictMs: 60_000, newId: () => `id-${Math.random()}`, saved: w.saved, stale: () => false, onHeld: () => {} })
  const limits = limitPause({ store, log: () => {}, tellOwner: () => {}, posted: () => '', end: () => [], notice: () => {}, replay: () => Promise.resolve(), scheduled: () => true, redeliver: () => 'sent', handed: () => {} })
  const retries = lostRuns({ store, log: () => {}, scheduled: () => true, redeliver: () => 'sent', gone: () => {} })
  const runs = runEvents({ event: () => {} }, () => 'trace-1')
  const incidents = kageletIncidents({ store, perHour: () => 1, stallMs: () => 1, retryable: () => false, retry: () => {}, pause: () => {}, say: text => incidentLines.push(text), last: () => ({ words: '', report: '' }), live: () => [], cut: () => {} })
  const control = threadControl({
    NAME: 'kage', hide: text => text.replaceAll(PRIVATE, '[secret]'), store, runs, stalls: { ...stallWatch(), asleep: () => w.asleep ?? 0 }, trust: { heard: () => {} },
    d: () => d, sdk: () => ({ endsOnly: (_, by) => w.only === by, endOwnTurn: () => !!w.interrupts }), kag: () => ({ incidents }), limits: () => limits, retries: () => retries,
    ends: () => ({ cut: (tasks, why) => void cut.push([why, tasks]) }), schedules: () => ({ list: () => w.jobs ?? [] }), ownerId: () => OWNER, topics: () => w.transcriptTopic,
    toSession: (_, t) => { sent.push(t); return w.deliverAs ?? 'held' }, handed: t => void handed.push(t), taskOver: (t, well) => void taken.push([t, well]), whereOf: () => 'the thread',
    markFailed: t => void marked.push(t), say: text => void said.push(text), reopen: () => void steps.push('reopen'), closedOnly: () => (steps.push('closed?'), false),
  })
  const run = (key: string, working = true) => { d.task(key, task(OWNER), Date.now()); d.connect(key, () => {}); if (working) busy.add(key) }
  const ask = (by: string, lane: Lane = 'main', o: Partial<Task> = {}) => control.deliver(thread('1.1'), task(by, o), '#test', lane, by)
  return { ...control, store, d, limits, retries, runs, incidents, incidentLines, said, marked, cut, taken, handed, sent, steps, run, ask }
}

const lost = (waiting: boolean, key: string = KEY) => ({ key, task: task(OWNER, { job: 'retry' }), since: 0, tries: 1, touched: 0, ...waiting && { at: 1 } })
const lostKept = (w: ReturnType<typeof world>) => Object.keys((w.store.load('lost-runs') ?? {}) as object)

describe('who may stop a thread', () => {
  test('a second sender before a session exists does not take the thread over', () => {
    const w = world()
    w.ask(MATE)
    w.ask(OTHER)
    assert.equal(w.stop(thread('1.1'), true, OTHER), STOP_REFUSED)
    assert.notEqual(w.stop(thread('1.1'), true, MATE), STOP_REFUSED)
  })

  test('a person ends their own turn only when the runner says it is only theirs, and only with stop now', () => {
    const w = world({ only: OTHER, interrupts: true })
    assert.equal(w.stop(thread('1.1'), true, MATE), STOP_REFUSED)
    assert.equal(w.stop(thread('1.1'), false, OTHER), STOP_REFUSED)
    assert.equal(w.stop(thread('1.1'), true, OTHER), OWN_TURN_STOPPED)
  })

  test('a turn the runner could not interrupt is not reported as stopped', () => {
    assert.equal(world({ only: OTHER, interrupts: false }).stop(thread('1.1'), true, OTHER), STOP_REFUSED)
  })
})

describe('the trust a task leaves', () => {
  const noted = (o: Partial<Task>, by = OWNER, saved?: Record<string, string>) => {
    const w = world({ saved })
    w.noteTrust(KEY, task(by, o))
    return w.store.trust(KEY)
  }
  const meta = (channel: string) => ({ meta: { channel, thread_ts: '1.1', place: '#test', permalink: '' } })

  test('only the sender who is the owner keeps a thread owner only', () => {
    assert.deepEqual({
      typed: noted({}), ownVoice: noted(meta('voice')), callerVoice: noted(meta('voice'), MATE),
      email: noted(meta('email')), agent: noted({ agent: { app: 'A0BOT' } }), guest: noted({ guest: 'Bo' }), outsider: noted({ outsider: 'Org' }),
    }, { typed: true, ownVoice: true, callerVoice: false, email: false, agent: false, guest: false, outsider: false })
  })

  test('after a restart, a thread with a session and no record is not owner only', () => {
    assert.equal(noted({}, OWNER, { [KEY]: 'id-before' }), false)
  })

  test('a need task leaves no record', () => {
    assert.equal(noted({ need: { name: 'x', id: '1' } }), undefined)
  })
})

describe('what a stop lets go', () => {
  test('work the usage limit holds is dropped and marked as stopped', () => {
    const w = world(), held = task(OWNER, { source: 'slack:held' })
    w.store.take('slack:held', 'slack', '{}', Date.now())
    w.limits.drain(Date.now())
    w.limits.hold(KEY, held, Date.now())
    assert.match(w.stopThread(KEY, true), /1 waiting message was let go/)
    assert.deepEqual(w.cut.flatMap(([why, tasks]) => tasks.map(t => [why, t.source])), [['stopped', 'slack:held']])
    assert.equal(w.store.raw('slack:held'), undefined)
  })

  test('a soft stop says it waits for the turn when only a side lane still runs', () => {
    const w = world()
    w.run(KEY, false)
    w.run(LANE)
    assert.match(w.stopThread(KEY, false), /^Stopping after the current turn\./)
  })

  test('a soft stop says it waits when the main thread has no session and a side lane still runs', () => {
    const w = world()
    w.run(LANE)
    assert.match(w.stopThread(KEY, false), /^Stopping after the current turn\./)
  })

  test('a soft stop keeps the retry that runs now, a hard stop forgets it', () => {
    for (const [hard, kept] of [[false, ['retry']], [true, []]] as const) {
      const w = world()
      w.run(KEY)
      w.store.save('lost-runs', { retry: lost(false) })
      w.stopThread(KEY, hard)
      assert.deepEqual(lostKept(w), kept)
    }
  })

  test('a waiting retry of a thread with no session is let go and counted', () => {
    const w = world()
    w.store.save('lost-runs', { retry: lost(true) })
    assert.equal(w.stopThread(KEY, false), 'Stopped. 1 waiting message was let go. The next tag starts it again.')
    assert.deepEqual([lostKept(w), w.cut.flatMap(([, tasks]) => tasks.map(t => t.job))], [[], ['retry']])
  })

  test('a retry waiting in a side lane is counted with the rest', () => {
    const w = world()
    w.run(LANE)
    w.store.save('lost-runs', { retry: lost(true, LANE) })
    assert.match(w.stopThread(KEY, true), /1 waiting message was let go\. Its side lane stops too\./)
  })

  test('the message of a dropped retry is handled, so it is not replayed', () => {
    const w = world(), source = 'slack:retried', retry = lost(true)
    retry.task.source = source
    w.store.take(source, 'slack', '{}', Date.now())
    w.limits.delivered(KEY, retry.task)
    w.store.save('lost-runs', { retry })
    w.stopThread(KEY, true)
    assert.equal(w.store.raw(source), undefined)
  })

  test('a kagelet run the owner stops raises no incident', () => {
    const key = `${KEY}#side-kagelet-posts`, raised = (stop: boolean) => {
      const w = world()
      w.run(key)
      w.runs.start(key, 'scheduled')
      const trace = w.runs.of(key)?.trace
      if (stop) w.stopThread(KEY, true)
      w.incidents.ended(key, 'the process ended', '', Date.now(), trace)
      return w.incidentLines.length
    }
    assert.deepEqual([raised(false), raised(true)], [1, 0])
  })
})

describe('a delivery that fails or is given up on', () => {
  test('a failed task is marked over and badly, and its message is not replayed', () => {
    const w = world(), t = task(OWNER, { source: 'slack:failed' })
    w.store.take('slack:failed', 'slack', '{}', Date.now())
    w.limits.delivered(KEY, t)
    w.failed(t)
    assert.deepEqual([w.taken.map(([x, well]) => [x.source, well]), w.handed.length, w.marked.length, w.store.raw('slack:failed')], [[['slack:failed', false]], 1, 1, undefined])
  })

  test('a verdict that fails to deliver changes nothing', () => {
    const w = world()
    w.failed({ type: 'verdict', request_id: 'r1', behavior: 'allow' })
    assert.deepEqual([w.taken, w.marked, w.said], [[], [], []])
  })

  test('tells the owner why the session would not start', () => {
    const w = world({ startFails: true })
    w.d.task(KEY, task(OWNER), Date.now())
    w.failed(task(OWNER, { origin: { channel: 'C0TEST1', ts: '' } }))
    w.failed(task(OWNER, { meta: { channel: 'email', thread_ts: '1.1', place: 'mail', permalink: '' } }))
    assert.equal(w.said.length, 2)
    assert.match(w.said[0]!, /scheduled run in #test.*Cause: no claude\./)
    assert.match(w.said[1]!, /for the thread, so that message has no answer yet\. Cause: no claude\./)
  })

  test('a given-up run is marked, and only a repeating job says so', () => {
    const told = (o: Partial<Task>) => {
      const w = world()
      w.gaveUp(task(OWNER, o))
      return [w.cut.map(([why]) => why), w.said.length]
    }
    assert.deepEqual([told({}), told({ job: 'j', once: true }), told({ job: 'j' })], [[['restarted'], 0], [['restarted'], 0], [['restarted'], 1]])
  })
})

describe('what a task carries in', () => {
  const at = () => `${Math.floor(Date.now() / 1000) - 3600}.000100`

  test('a message that waited while the computer slept says it is late', () => {
    const w = world({ asleep: 3600_000 })
    w.ask(MATE, 'main', { origin: { channel: 'C0TEST1', ts: at() } })
    assert.match(w.sent[0]!.content, /reached you late, because this computer was asleep/)
  })

  test('hides a private value in the topic it keeps, and hands the task on as it was written', () => {
    const w = world()
    w.ask(OWNER, 'main', { content: `check ${PRIVATE} now` })
    assert.equal(w.store.topic(KEY), 'check [secret] now')
    assert.match(w.sent[0]!.content, new RegExp(PRIVATE))
  })
  test('hides a private value in a job that a stop names, also across the cut', () => {
    const w = world({ jobs: [job(`${'x'.repeat(50)} ${PRIVATE}`)] })
    w.run(KEY)
    const said = w.stop(thread('1.1'), true, OWNER)
    assert.match(said, /x{50} \[secret\]/)
    assert.doesNotMatch(said, /the pri/)
  })
  test('keeps the first topic a thread had', () => {
    const w = world()
    w.ask(MATE, 'main', { content: 'first words' })
    const first = w.store.topic(KEY)
    w.ask(MATE, 'main', { content: 'other words' })
    assert.match(first ?? '', /first words/)
    assert.equal(w.store.topic(KEY), first)
  })

  test('takes the topic of a session that already has a transcript over the new words', () => {
    const w = world({ saved: { [KEY]: 'id-before' }, transcriptTopic: 'the plan' })
    w.ask(MATE, 'main', { content: 'other words' })
    assert.equal(w.store.topic(KEY), 'the plan')
  })

  test('brings the thread back before it asks whether the thread is closed', () => {
    const w = world()
    w.closedTo(KEY, task(MATE))
    assert.deepEqual(w.steps, ['reopen', 'closed?'])
  })
})
