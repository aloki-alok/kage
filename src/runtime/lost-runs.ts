import { ownerLines } from '../core/messages.ts'
import { asCounted, RERUNS } from '../core/rerun.ts'
import type { Task } from '../core/task.ts'
import { answerId, sourceOf } from './limit-pause.ts'
import { log, logKey } from './log.ts'
import type { Store } from './store.ts'

const MIN = 60_000
const WAITS = [5 * MIN, 10 * MIN, 20 * MIN, 40 * MIN]
const LONGEST_WAIT = 60 * MIN
const GIVE_UP_AFTER = 12 * 60 * MIN
const SAME_OUTAGE = 2 * 60 * MIN
const SAVED = 'lost-runs'

type Lost = { key: string; task: Task; since: number; tries: number; at?: number; starts?: number; touched: number }
type Options = {
  store: Pick<Store, 'load' | 'save'>
  scheduled: (job: string) => boolean
  redeliver: (key: string, task: Task) => unknown
  gone: (task: Task, crashed?: true) => void
  log: (...a: unknown[]) => void
  note?: (key: string, task: Task) => string
}

const idOf = (t: Task) => answerId(t) ?? t.job ?? sourceOf(t) ?? t.id ?? `${t.meta.channel}:${t.meta.thread_ts}:${t.since}`

function again(o: Options, { key, task }: Lost): Task {
  return task.scheduled && !task.reached ? task : asCounted(task, o.note?.(key, task) ?? '', 'offline')
}

export const lostTasks = (store: Pick<Store, 'load'>) => Object.values((store.load(SAVED) ?? {}) as Record<string, Lost>).filter(run => run.at !== undefined)

export function lostRuns(o: Options) {
  const all = () => (o.store.load(SAVED) ?? {}) as Record<string, Lost>
  const save = (runs: Record<string, Lost>) => o.store.save(SAVED, Object.keys(runs).length ? runs : undefined)
  const forget = (job: string) => { const { [job]: _, ...rest } = all(); save(rest) }
  return {
    add(key: string, tasks: Task[], now: number) {
      for (const task of tasks) {
        const job = idOf(task), last = all()[job], before = last && now - last.touched < SAME_OUTAGE ? last : undefined
        const since = before?.since ?? now, tries = before?.tries ?? 0
        if (now - since >= GIVE_UP_AFTER) { forget(job); o.gone(task); continue }
        save({ ...all(), [job]: { key, task, since, tries: tries + 1, touched: now, at: now + (WAITS[tries] ?? LONGEST_WAIT) } })
        o.log('a run could not reach Claude, so it runs again later', logKey(job))
      }
    },
    holds: (t: Task) => all()[idOf(t)]?.at !== undefined,
    stopped(key: string, ends: boolean): Task[] {
      const runs = Object.entries(all()).filter(([, run]) => run.key === key && (ends || run.at !== undefined))
      for (const [job] of runs) forget(job)
      return runs.flatMap(([, run]) => run.at === undefined ? [] : [run.task])
    },
    settled(tasks: Task[]) { for (const t of tasks) if (idOf(t) in all()) forget(idOf(t)) },
    tick(now: number) {
      for (const [job, run] of Object.entries(all())) {
        if (run.at === undefined || now < run.at) continue
        if (run.task.job && !run.task.once && !run.task.ownerAnswer && !o.scheduled(run.task.job)) { forget(job); continue }
        if ((run.starts ?? 0) >= RERUNS) { forget(job); o.gone(run.task, true); continue }
        save({ ...all(), [job]: { ...run, touched: now, starts: (run.starts ?? 0) + 1 } })
        if (o.redeliver(run.key, again(o, run)) === 'held') { forget(job); continue }
        const { at: _, starts: __, ...out } = all()[job]!
        save({ ...all(), [job]: out })
      }
    },
  }
}

const UNSAID = 'lost-messages'
const BATCH_MS = 60_000
const SHOWN = 20
type Row = { source: string; connector: string; at: number }
type Unsaid = { source: string; line: string }
type Teller = {
  store: Pick<Store, 'raw' | 'handled' | 'load' | 'save'>
  say: (text: string) => void
  soon?: (fn: () => void, ms: number) => void
}

function lineOf({ source, connector, at }: Row): string {
  const [, chat] = /^slack:([A-Z0-9]+):/.exec(source) ?? []
  const where = !chat ? connector : `Slack, ${chat.startsWith('D') ? 'a direct message' : `<#${chat}>`}`
  return `${where}, heard ${new Date(at).toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

export function lostMessages(o: Teller) {
  const soon = o.soon ?? ((fn, ms) => { setTimeout(fn, ms).unref() })
  let waiting = false
  const later = () => { if (!waiting) soon(tell, BATCH_MS); waiting = true }
  const all = () => (o.store.load(UNSAID) ?? []) as Unsaid[]
  function add(row: Row) {
    if (!all().some(l => l.source === row.source)) o.store.save(UNSAID, [...all(), { source: row.source, line: lineOf(row) }])
    o.store.handled(row.source)
    log('a message was not acted on, so the owner is told', logKey(row.source))
  }
  function tell() {
    waiting = false
    const lost = all()
    if (!lost.length) return
    o.say(ownerLines.messagesLost(lost.slice(0, SHOWN).map(l => l.line), lost.length))
    o.store.save(UNSAID, undefined)
  }
  if (all().length) later()
  return {
    failed(source: string) {
      const row = o.store.raw(source)
      if (!row) return
      add({ source, ...row })
      later()
    },
  }
}
