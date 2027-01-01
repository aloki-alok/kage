import { randomUUID } from 'node:crypto'
import type { Delivery } from '../core/sessions.ts'
import type { Task } from '../core/task.ts'
import { runsOnClock } from '../core/cron.ts'
import { freshRun } from '../core/rerun.ts'
import type { limitPause } from '../runtime/limit-pause.ts'
import { type openTurns, rerunId, type LeftTurn } from '../runtime/open-turns.ts'
import { log, logKey } from '../runtime/log.ts'
import type { lostMessages, lostRuns } from '../runtime/lost-runs.ts'
import type { Inbox, Store } from '../runtime/store.ts'
import { replayMissed } from './startup.ts'
import type { turnEnds } from './turn-ends.ts'

type Sessions = {
  closedTo: (key: string, task: Task) => boolean
  limits: Pick<ReturnType<typeof limitPause>, 'hold' | 'resume' | 'delivered'>
  noteTrust: (key: string, task: Task) => void
  rotate: (key: string, task: Task) => Task
  dispatch: (key: string, task: Task) => Delivery
  tracked: (key: string) => boolean
  turns: Pick<ReturnType<typeof openTurns>, 'opened' | 'sent' | 'closed'>
  busy: (key: string) => boolean
  started: (key: string, task: Task, busy: boolean) => void
  removeJob: (id: string) => void
}

export function sessionHandoff(o: Sessions) {
  const handed = (t: Task) => { if (t.due && t.job) o.removeJob(t.job) }
  const accepted = (key: string, task: Task) => { if (o.tracked(key)) o.turns.opened(key, task, Date.now()) }
  function toSession(key: string, task: Task): Delivery {
    if (o.closedTo(key, task)) { o.turns.closed([task]); return 'sent' }
    if (o.limits.hold(key, Object.assign(task, { since: task.since ?? Date.now() }), Date.now())) { o.turns.closed([task]); return 'held' }
    o.noteTrust(key, task)
    const busy = o.busy(key), run = o.limits.resume(task), ready = run.resumed || run.nudged ? run : o.rotate(key, run), r = o.dispatch(key, ready)
    if (r === 'failed') { handed(run); return r }
    accepted(key, ready)
    o.limits.delivered(key, run)
    if (o.tracked(key)) o.started(key, ready, busy)
    return r
  }
  const handBack = (key: string, tasks: Task[]) => tasks.filter(t => toSession(key, t) === 'failed')
  return {
    toSession,
    accepted(key: string, task: Task) { accepted(key, task); if (o.tracked(key)) o.started(key, task, true) },
    handBack,
    answered(key: string, answer: Task) {
      const step: Task = { ...freshRun(answer), ownerAnswer: true, id: randomUUID() }
      accepted(key, step)
      const back = handBack(key, [step])
      o.turns.closed(back)
      return back
    },
    handed,
    sent(key: string, task: Task) {
      handed(task)
      if (o.tracked(key)) o.turns.sent(key, task, Date.now())
    },
  }
}

export function hubInbox(store: Pick<Store, 'take' | 'has'>, handled: (source: string) => void, lost: Pick<ReturnType<typeof lostMessages>, 'failed'>): Inbox {
  return { take: (source, connector, payload) => store.take(source, connector, payload, Date.now()), handled, failed: lost.failed, has: source => store.has(source) }
}

type Restart = {
  started: number
  store: Pick<Store, 'unhandled' | 'handled' | 'raw' | 'release' | 'schedules' | 'removeSchedule' | 'fired' | 'jobState'>
  turns: Pick<ReturnType<typeof openTurns>, 'left' | 'take' | 'text' | 'first'>
  limits: Pick<ReturnType<typeof limitPause>, 'holds' | 'owed'>
  retries: Pick<ReturnType<typeof lostRuns>, 'holds' | 'settled'>
  ends: Pick<ReturnType<typeof turnEnds>, 'restarted'>
  lost: Pick<ReturnType<typeof lostMessages>, 'failed'>
  replayOf: (connector: string) => ((source: string, payload: string) => Promise<unknown>) | undefined
  send: (key: string, task: Task) => string
  known: (key: string) => boolean
  note: (key: string, task: Task, since: number) => string
  now: number
}

function replay(o: Restart, row: LeftTurn): boolean {
  const raw = o.store.raw(row.id), play = raw && o.replayOf(raw.connector)
  if (play) {
    o.store.release(row.id, o.now)
    o.turns.take([row])
    void play(row.id, raw.payload).catch(e => { log('replay failed', logKey(row.id), e); o.lost.failed(row.id) })
    return true
  }
  const content = o.turns.text(row.id, o.now)
  return !!content && o.send(row.key, { ...row.task, content, replayed: true }) !== 'failed'
}

function clockRuns(o: Restart) {
  const plain = (t: Task) => {
    const s = t.scheduled && !t.once && !t.ownerAnswer ? o.store.schedules().find(x => x.id === t.job) : undefined
    return !!s && s.recurring && runsOnClock(s, true) && !(s.appReply && o.store.jobState(s.id).appRetry)
  }
  return {
    handedSinceStart: (t: Task) => plain(t) && (t.since ?? 0) >= o.started,
    send: (key: string, task: Task) => {
      const delivery = o.send(key, task)
      if (delivery !== 'failed' && plain(task)) o.store.fired(task.job!, o.now)
      return delivery
    },
  }
}

export function recover(o: Restart) {
  const left = o.turns.left(), rows = left.filter(r => r.at < o.started)
  const keep = [...left.map(r => r.id), ...o.limits.owed()]
  replayMissed(o.store, o.replayOf, o.now, { keep, before: o.started, first: o.turns.first, failed: o.lost.failed })
  const runs = clockRuns(o)
  o.ends.restarted(rows, o.now, {
    known: o.known, send: runs.send, note: o.note, held: t => o.limits.holds(t) || o.retries.holds(t) || runs.handedSinceStart(t),
    handed: t => { o.store.removeSchedule(t.job!) },
    scheduled: id => o.store.schedules().some(s => s.id === id),
    first: row => o.turns.first(rerunId(row)),
    replay: row => replay({ ...o, send: runs.send }, row),
    drop: row => { o.turns.take([row]); o.retries.settled([row.task]) },
  })
}
