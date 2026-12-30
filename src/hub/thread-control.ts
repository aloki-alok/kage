import { answersInThread } from '../core/blocks.ts'
import { stopLine, stopReply, topicOf } from '../core/board.ts'
import { sessionKey, type Conversation, type Lane } from '../core/conversations.ts'
import { senderOf, whatStops } from '../core/gate.ts'
import { ownerLines } from '../core/messages.ts'
import { saysLate } from '../core/person-waits.ts'
import { startFailedNote, type Delivery, type Dispatcher } from '../core/sessions.ts'
import type { Task } from '../core/task.ts'
import { cutLine } from '../core/unfinished.ts'
import type { runEvents } from '../runtime/ledger.ts'
import type { limitPause } from '../runtime/limit-pause.ts'
import { log, logKey } from '../runtime/log.ts'
import type { lostRuns } from '../runtime/lost-runs.ts'
import { jobRan } from '../runtime/monitor-health.ts'
import type { ToSession } from '../runtime/protocol.ts'
import type { scheduler } from '../runtime/scheduler.ts'
import type { sdkSessions } from '../runtime/sdk-sessions.ts'
import type { stallWatch } from '../runtime/stalls.ts'
import type { Store } from '../runtime/store.ts'
import type { hubKagelets } from './kagelets.ts'
import type { turnEnds } from './turn-ends.ts'

type Parts = {
  hide: (s: string) => string
  NAME: string
  store: Store
  runs: ReturnType<typeof runEvents>
  stalls: ReturnType<typeof stallWatch>
  trust: { heard: (key: string, t: Task) => void }
  d: () => Dispatcher<ToSession>
  sdk: () => Pick<ReturnType<typeof sdkSessions>, 'endsOnly' | 'endOwnTurn'> | undefined
  kag: () => Pick<ReturnType<typeof hubKagelets>, 'incidents'>
  limits: () => Pick<ReturnType<typeof limitPause>, 'drop' | 'turn'>
  retries: () => Pick<ReturnType<typeof lostRuns>, 'stopped'>
  ends: () => Pick<ReturnType<typeof turnEnds>, 'cut'>
  schedules: () => Pick<ReturnType<typeof scheduler>, 'list'>
  ownerId: () => string
  topics: (id: string) => string | undefined
  toSession: (key: string, task: Task) => Delivery
  handed: (t: Task) => void
  taskOver: (t: Task, well: boolean) => void
  whereOf: (t: Task) => string
  markFailed: (t: Task) => unknown
  say: (text: string) => unknown
  reopen: (key: string) => void
  closedOnly: (key: string, t: Task) => boolean
}

function stopping(o: Parts, starters: Map<string, string>) {
  function stopThread(key: string, cut: boolean): string {
    const now = Date.now(), held = o.limits().drop(key)
    const end = (k: string) => {
      o.kag().incidents.stopped(k, o.runs.of(k)?.trace); const r = o.d().endThread(k, cut)
      if ('ok' in r) o.runs.end(k, 'cut: stopped')
      const retrying = o.retries().stopped(k, !('ok' in r && r.ending)), dropped = [...('ok' in r ? r.dropped.filter((m): m is Task => m.type === 'task') : []), ...retrying]
      if (dropped.length) o.limits().turn(k, dropped, undefined, now)
      o.ends().cut(dropped, 'stopped')
      return { r: retrying.length && !('ok' in r) ? { ok: true as const, dropped: [] } : r, dropped: dropped.length }
    }
    const lanes = o.d().lanesOf(key).map(end).filter(l => 'ok' in l.r)
    const { r, dropped } = end(key); o.ends().cut(held, 'stopped')
    const let_go = dropped + held.length + lanes.reduce((n, l) => n + l.dropped, 0)
    const laneEnding = lanes.some(l => 'ok' in l.r && l.r.ending)
    const main = 'ok' in r ? { ...r, ...(laneEnding && { ending: true as const }), dropped: let_go }
      : lanes.length || held.length ? { ok: true as const, ...(laneEnding && { ending: true as const }), dropped: let_go } : r
    return stopLine(main, o.schedules().list(key).map(s => o.hide(s.prompt).slice(0, 60)), lanes.length)
  }
  const stops = (by: string, key: string) => whatStops(by, o.ownerId(), starters, key, () => !!o.sdk()?.endsOnly(key, by))
  const stop = (c: Conversation, cut: boolean, by: string) => {
    const key = sessionKey(c, { lane: 'main' })
    return stopReply(stops(by, key), cut, () => stopThread(key, cut), () => !!o.sdk()?.endOwnTurn(key, by))
  }
  return { stopThread, stops, stop }
}

function delivering(o: Parts, starters: Map<string, string>) {
  return (c: Conversation, task: Task, place: string, lane: Lane = 'main', by?: string) => {
    const key = sessionKey(c, { lane })
    if (by && !o.d().idOf(key) && !starters.has(key)) starters.set(key, by)
    o.store.seen(key, c, place, Date.now())
    if (!o.store.topic(key)) { const existing = o.d().idOf(key); const topic = (existing ? o.topics(existing) : undefined) ?? topicOf(o.hide(task.content)); if (topic) o.store.setTopic(key, topic) }
    const was = o.d().idOf(key)
    const r = o.toSession(key, saysLate(task, Date.now(), o.stalls.asleep))
    log(`task for ${place} (${logKey(key)}): ${task.fromOwner ? 'from the owner' : 'not from the owner'}${task.scheduled ? ', scheduled' : ''}, ${was && was === o.d().idOf(key) ? 'resumes its session' : 'new session'}`)
    return r
  }
}

export function threadControl(o: Parts) {
  const starters = new Map<string, string>()
  function failed(m: ToSession) {
    if (m.type !== 'task') return
    o.limits().turn('', [m], undefined, Date.now()); o.taskOver(m, false)
    if (m.job) jobRan(o.store, m.job, false, Date.now())
    o.handed(m)
    log('could not deliver to a session:', m.meta.place, m.origin.ts, `(attach: tmux attach -t ${o.NAME})`)
    if (!m.origin.ts) void o.say(startFailedNote(m.meta.place, o.d().lastStartError(), true))
    else if (!answersInThread(m)) void o.say(startFailedNote(o.whereOf(m), o.d().lastStartError()))
    else o.markFailed(m)
  }
  const gaveUp = (task: Task) => { o.ends().cut([task], 'restarted'); if (task.job && !task.once) void o.say(ownerLines.turnUnfinished(task.meta.place, cutLine('restarted', false)!)) }
  const closedTo = (key: string, t: Task) => { o.reopen(key); return o.closedOnly(key, t) }
  const noteTrust = (key: string, t: Task) => {
    o.trust.heard(key, t)
    if (!t.need) o.store.noteTask(key, senderOf(t) === 'owner', key in o.d().saved())
  }
  return { ...stopping(o, starters), deliver: delivering(o, starters), failed, gaveUp, closedTo, noteTrust }
}
