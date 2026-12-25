import type { Task } from '../core/task.ts'
import type { Store } from './store.ts'

const MIN = 60_000
const WAITS = [5 * MIN, 10 * MIN, 20 * MIN, 40 * MIN]
const LONGEST_WAIT = 60 * MIN
const GIVE_UP_AFTER = 12 * 60 * MIN
const SAME_OUTAGE = 2 * 60 * MIN
const SAVED = 'lost-runs'

type Lost = { key: string; task: Task; since: number; tries: number; at?: number; touched: number }
type Options = {
  store: Pick<Store, 'load' | 'save'>
  scheduled: (job: string) => boolean
  redeliver: (key: string, task: Task) => void
  gone: (task: Task) => void
  log: (...a: unknown[]) => void
}

export function lostRuns(o: Options) {
  const all = () => (o.store.load(SAVED) ?? {}) as Record<string, Lost>
  const save = (runs: Record<string, Lost>) => o.store.save(SAVED, Object.keys(runs).length ? runs : undefined)
  const forget = (job: string) => { const { [job]: _, ...rest } = all(); save(rest) }
  return {
    add(key: string, tasks: Task[], now: number) {
      for (const task of tasks) {
        const job = task.job!, last = all()[job], before = last && now - last.touched < SAME_OUTAGE ? last : undefined
        const since = before?.since ?? now, tries = before?.tries ?? 0
        if (now - since >= GIVE_UP_AFTER) { forget(job); o.gone(task); continue }
        save({ ...all(), [job]: { key, task, since, tries: tries + 1, touched: now, at: now + (WAITS[tries] ?? LONGEST_WAIT) } })
        o.log('a scheduled run could not reach Claude, so it runs again later', job)
      }
    },
    settled(tasks: Task[]) { for (const t of tasks) if (t.job && t.job in all()) forget(t.job) },
    tick(now: number) {
      for (const [job, run] of Object.entries(all())) {
        if (run.at === undefined || now < run.at) continue
        if (!run.task.once && !o.scheduled(job)) { forget(job); continue }
        const { at: _, ...sent } = run
        save({ ...all(), [job]: { ...sent, touched: now } })
        o.redeliver(run.key, run.task)
      }
    },
  }
}
