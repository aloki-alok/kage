import { randomUUID } from 'node:crypto'
import { clockTime } from '../core/board.ts'
import type { Task } from '../core/task.ts'
import type { Store } from './store.ts'
import { logKey } from './log.ts'
import { ownerLines } from '../core/messages.ts'
import { RESUME_NOTE } from '../core/unfinished.ts'
import { asRerun, postedSince, rerunNote, rerunOf, RERUNS, type Reached } from '../core/rerun.ts'

export type Limit = { kind: 'rate_limit' | 'overloaded'; until?: number; window?: string }
const RETRY = { rate_limit: 15 * 60_000, overloaded: 5 * 60_000 }

export const answerId = (t: Task) => (t.ownerAnswer && t.id ? `answer:${t.id}` : undefined)
export const sourceOf = (t: Task) => (t.scheduled || answerId(t) ? undefined : t.source ?? (t.origin.ts ? `slack:${t.origin.channel}:${t.origin.ts}` : undefined))

type Options = {
  store: Pick<Store, 'delivered' | 'hold' | 'held' | 'release' | 'handled' | 'load' | 'save'>
  notice: (task: Task, text: string) => void
  end: (key: string) => Task[] | void
  replay: (row: { source: string; connector: string; payload: string }) => Promise<unknown>
  redeliver: (key: string, task: Task) => void
  scheduled: (job: string) => boolean
  log: (...a: unknown[]) => void
  tellOwner: (text: string) => void
  event?: (detail: string) => void
  defers?: (key: string) => boolean
  settle?: (tasks: Task[], done: boolean) => void
  time?: (at: number, now: number) => string
  posted?: () => string
  stop?: (task: Task, why: 'limit' | 'restarted') => void
  handed?: (task: Task) => void
}
type Pause = {
  o: Options; until?: number; drainUntil: number; open: Set<string>; told: Record<string, number>
  owed: Map<string, OwedRun>; counts: { limitHits: number; held: number; replays: number; replayFailures: number }
  kind: Limit['kind']; probing?: string
}
const TOLD = 'limit-told'
const OWED = 'limit-owed'
type OwedRun = { key: string; task: Task; repeats?: boolean; starts?: number }
type Owed = { until: number; runs: [string, OwedRun][] }
const HELD = 'limit-held-tasks'
type HeldTasks = Record<string, { key: string; task: Task }>
const CUT = 'limit-reruns'
type Earlier = { reached: Reached; since: number }
const earlier = ({ o }: Pause) => (o.store.load(CUT) ?? {}) as Record<string, Earlier>
function remember(p: Pause, source: string, was: Earlier | undefined) {
  const all = earlier(p)
  if (was) all[source] = was
  else if (source in all) delete all[source]
  else return
  p.o.store.save(CUT, Object.keys(all).length ? all : undefined)
}
const noteFor = ({ o }: Pause, t: Task, since: number) => rerunNote('limit', postedSince(o.posted?.() ?? '', t, since))
const again = (p: Pause, t: Task) => (t.reached ? asRerun(t, noteFor(p, t, t.since ?? 0), 'limit') : t)
const kagelets = (t: Task) => !!(t.handoff || t.need || t.handover)
const threadOf = (key: string) => key.split('#')[0]!
const heldTasks = ({ o }: Pause) => (o.store.load(HELD) ?? {}) as HeldTasks
function noteHeld(p: Pause, change: (all: HeldTasks) => void) {
  const all = heldTasks(p)
  change(all)
  p.o.store.save(HELD, Object.keys(all).length ? all : undefined)
}

export function limitPause(o: Options) {
  const p: Pause = { o, drainUntil: 0, open: new Set(), told: (o.store.load(TOLD) ?? {}) as Record<string, number>, owed: new Map(), counts: { limitHits: 0, held: 0, replays: 0, replayFailures: 0 }, kind: 'rate_limit' }
  return {
    counts: p.counts,
    paused: (now = Date.now()) => (p.until === undefined ? undefined
      : { until: p.until, held: o.store.held().length + p.owed.size, ...(now < p.drainUntil && { draining: true as const }) }),
    draining: (now: number) => now < p.drainUntil,
    drain(now: number) {
      p.drainUntil = now + 10_000
      p.until = Math.max(p.until ?? 0, p.drainUntil)
    },
    restore() {
      for (const r of o.store.held()) p.until = Math.max(p.until ?? 0, r.until)
      const owed = o.store.load(OWED) as Owed | undefined
      if (!owed) return
      for (const [job, run] of owed.runs) p.owed.set(job, run)
      p.until = Math.max(p.until ?? 0, owed.until)
    },
    hold(key: string, t: Task, now: number): boolean {
      if (p.until === undefined) return false
      if (!t.scheduled && !p.probing && now >= p.drainUntil) {
        p.probing = threadOf(key)
        o.log('a new message in the pause: trying it once to see whether the limit lifted')
        return false
      }
      return keep(p, key, t, { kind: p.kind }, now)
    },
    delivered(key: string, t: Task) {
      const source = sourceOf(t)
      if (source && (o.defers?.(key) ?? true) && o.store.delivered(source)) p.open.add(source)
    },
    holds(t: Task): boolean {
      const source = sourceOf(t), answer = answerId(t)
      if (answer) return p.owed.has(answer)
      return (!!t.job && p.owed.has(t.job)) || (!!source && (o.store.held().some(r => r.source === source) || [...p.owed.values()].some(r => sourceOf(r.task) === source)))
    },
    drop: (key: string) => drop(p, key),
    owed: () => [...p.owed.values()].flatMap(r => sourceOf(r.task) ?? []),
    handled(source: string) { if (!p.open.has(source)) o.store.handled(source) },
    resume(t: Task): Task {
      const source = sourceOf(t), was = source && !t.nudged ? earlier(p)[source] : undefined
      return was ? asRerun({ ...t, reached: was.reached, since: was.since }, noteFor(p, t, was.since), 'limit') : t
    },
    turn(key: string, tasks: Task[], limit: Limit | undefined, now: number, done = false) {
      if (limit) limited(p, key, tasks, limit, now)
      else cleared(p, key, tasks, now, done)
    },
    async tick(now: number) { if (p.until !== undefined && now >= p.until) await lift(p) },
  }
}

function setTold({ o, told }: Pause, key: string, at: number | undefined, now: number) {
  if (at === undefined) delete told[threadOf(key)]
  else told[threadOf(key)] = at
  for (const [k, v] of Object.entries(told)) if (v < now - 30 * 60_000) delete told[k]
  o.store.save(TOLD, Object.keys(told).length ? told : undefined)
}

export const owedTasks = (store: Pick<Store, 'load'>) => ((store.load(OWED) as Owed | undefined)?.runs ?? []).map(([, run]) => run)
const saveOwed = ({ o, owed, until }: Pause) => o.store.save(OWED, owed.size ? { until: until ?? 0, runs: [...owed] } satisfies Owed : undefined)

function keep(p: Pause, key: string, t: Task, limit: Limit, now: number): boolean {
  const { o } = p
  const source = sourceOf(t)
  if (source && t.reached) remember(p, source, { reached: t.reached, since: t.since ?? now })
  if (source && !t.content.startsWith(RESUME_NOTE) && (!t.resumed || earlier(p)[source]?.reached === 'tools') && o.store.hold(source, p.until!)) {
    p.open.add(source)
    noteHeld(p, all => { all[source] = { key, task: { ...t, content: '' } } })
  }
  else if (t.scheduled && t.job && !answerId(t)) { p.owed.set(t.job, { key, task: t, repeats: !t.once }); saveOwed(p); o.handed?.(t) }
  else if (kagelets(t)) return false
  else { p.owed.set(answerId(t) ?? `task:${randomUUID()}`, { key, task: t }); saveOwed(p) }
  p.counts.held++
  if (p.until! > Math.max(p.drainUntil, now) && p.until! - (p.told[threadOf(key)] ?? -Infinity) > 30 * 60_000) {
    setTold(p, key, p.until!, now)
    const at = (o.time ?? clockTime)(p.until!, now)
    o.notice(t, limit.kind === 'overloaded' ? `Paused: Claude is overloaded. I'll try again at ${at}.` : `Paused by the usage limit until ${at}. I'll pick this up then.`)
  }
  return true
}

function drop(p: Pause, key: string): Task[] {
  const { o } = p, here = (k: string) => k === key || k.startsWith(`${key}#`)
  const waiting = new Set(o.store.held().map(r => r.source))
  const rows = Object.entries(heldTasks(p)).filter(([source, h]) => waiting.has(source) && here(h.key))
  const kept = [...p.owed].filter(([, run]) => here(run.key) && (!run.task.scheduled || answerId(run.task)))
  for (const [source] of rows) {
    p.open.delete(source)
    remember(p, source, undefined)
    o.store.handled(source)
  }
  for (const [job] of kept) p.owed.delete(job)
  if (rows.length) noteHeld(p, all => { for (const [source] of rows) delete all[source] })
  if (kept.length) saveOwed(p)
  const tasks = [...rows.map(([, h]) => h.task), ...kept.map(([, run]) => run.task)]
  if (tasks.length) o.settle?.(tasks, false)
  return tasks
}

function cleared(p: Pause, key: string, tasks: Task[], now: number, done: boolean) {
  const { o } = p
  o.settle?.(tasks, done)
  if (p.probing === threadOf(key) && p.until !== undefined) { p.probing = undefined; o.log('the limit lifted early'); void lift(p) }
  if (key === threadOf(key) && key in p.told) setTold(p, key, undefined, now)
  for (const t of tasks) finished(p, t)
}

function finished(p: Pause, t: Task) {
  const s = sourceOf(t)
  if (!s) return
  remember(p, s, undefined)
  if (p.open.delete(s)) p.o.store.handled(s)
}

function limited(p: Pause, key: string, tasks: Task[], limit: Limit, now: number) {
  const { o } = p
  if (p.probing === threadOf(key)) p.probing = undefined
  p.counts.limitHits++
  p.kind = limit.kind
  const resets = limit.until && limit.until > now ? limit.until : now + RETRY[limit.kind]
  p.until = Math.max(p.until ?? 0, resets)
  o.log(`${limit.kind === 'overloaded' ? 'overload' : 'usage limit'} hit in ${logKey(key)}: paused until ${new Date(p.until).toISOString()}, ${tasks.length} task${tasks.length === 1 ? '' : 's'} held`)
  const all = [...tasks, ...o.end(key) ?? []]
  o.event?.(`${limit.kind}${limit.window ? ` window=${limit.window}` : ''} wait_s=${Math.round((resets - now) / 1000)} held=${all.length}`)
  const over = o.stop ? all.filter(t => !kagelets(t) && rerunOf(t.reached, !!t.resumed && !!t.reached) === 'stop') : []
  for (const t of all.filter(t => !over.includes(t))) if (!keep(p, key, t, limit, now) && !t.handoff) o.log('left a task to the kagelet that asked for it', logKey(key), t.meta.place)
  o.settle?.(all, false)
  for (const t of over) { o.stop!(t, 'limit'); finished(p, t) }
}

function goOut(p: Pause, job: string, run: OwedRun) {
  const { o } = p, { key, task, repeats } = run
  const dropped = repeats && !o.scheduled(job), spent = (run.starts ?? 0) >= RERUNS
  if (!dropped && !spent) {
    run.starts = (run.starts ?? 0) + 1
    saveOwed(p)
  }
  p.owed.delete(job)
  if (dropped) o.log('a held run was dropped, because its job no longer runs', job)
  else if (spent) o.stop?.(task, 'restarted')
  else { p.counts.replays++; o.redeliver(key, again(p, task)) }
  saveOwed(p)
}

async function lift(p: Pause) {
  const { o } = p
  p.until = undefined
  const rows = o.store.held()
  o.log(`the pause is over: replaying ${rows.length} held message${rows.length === 1 ? '' : 's'} and ${p.owed.size} kept task${p.owed.size === 1 ? '' : 's'}`)
  const lost: string[] = []
  for (const r of rows) {
    if (!o.store.held().some(h => h.source === r.source)) continue
    noteHeld(p, all => { delete all[r.source] })
    o.store.release(r.source, Date.now())
    p.open.delete(r.source)
    try { await o.replay(r); p.counts.replays++ } catch (e) {
      p.counts.replayFailures++
      o.log('replay failed', logKey(r.source), e)
      o.store.handled(r.source)
      lost.push(r.source)
    }
  }
  if (lost.length) o.tellOwner(ownerLines.limitLost(lost))
  for (const [job, run] of [...p.owed]) goOut(p, job, run)
}
