import { randomUUID } from 'node:crypto'
import type { Task } from '../core/task.ts'
import { answerId, sourceOf } from './limit-pause.ts'
import type { Saved } from './store.ts'

export type OpenTurn = { key: string; at: number; sent?: true; unread?: true; text?: string; task: Task }
export type LeftTurn = OpenTurn & { id: string }
const NAME = 'open-turns'
const RERUN = 'boot-reruns'
const RERUN_KEPT_MS = 24 * 3600_000
export const INBOX_KEPT_MS = 7 * 86_400_000
const NO_INBOX = /^(job|once|app|answer):/

const resumable = (t: Task) => (t.handoff || t.need || t.handover ? undefined : answerId(t) ?? (t.once ? `once:${t.job}` : t.scheduled ? `job:${t.job}`
  : sourceOf(t) ?? (t.id && t.meta.channel === 'mac' ? `app:${t.meta.thread_ts}:${t.id}` : undefined)))

export const rerunId = (row: LeftTurn) => (NO_INBOX.test(row.id) ? `${row.id}@${row.at}` : row.id)

const named = ([saved, row]: [string, LeftTurn]): [string, LeftTurn] => {
  if (!/^(app|answer):/.test(saved)) return [saved, { ...row, id: saved }]
  const task = { ...row.task, id: saved.slice(saved.lastIndexOf(':') + 1) }, id = answerId(task) ?? saved
  return [id, { ...row, id, task }]
}

export function openTurns(store: Saved) {
  const read = () => Object.fromEntries(Object.entries((store.load(NAME) ?? {}) as Record<string, LeftTurn>).map(named))
  const put = (name: string, all: object) => store.save(name, Object.keys(all).length ? all : undefined)
  const write = (all: Record<string, LeftTurn>) => put(NAME, all)
  function note(key: string, task: Task, now: number, sent?: true) {
    if (task.meta.channel === 'mac') task.id ??= randomUUID()
    const source = resumable(task)
    if (!source) return
    const all = read(), had = all[source]
    const { said: _, ...shell } = task
    const handed = sent ?? had?.sent ?? task.resumed
    const unread = handed && !task.resumed && !task.nudged && !had?.task.reached && !(had?.sent && !had.unread)
    const text = (!handed || unread) && NO_INBOX.test(source) ? task.content : undefined
    all[source] = { id: source, key, at: had?.at ?? now, ...handed && { sent: true as const }, ...unread && { unread }, ...text && { text }, task: { ...shell, ...had?.task.reached && { reached: had.task.reached }, content: '' } }
    write(all)
  }
  const left = (): LeftTurn[] => Object.values(read()).map(({ text: _, ...row }) => row)
  return {
    opened: (key: string, task: Task, now: number) => note(key, task, now),
    sent: (key: string, task: Task, now: number) => note(key, task, now, true),
    reached(tasks: Task[]) {
      const all = read()
      for (const t of tasks) {
        const row = all[resumable(t) ?? '']
        if (!row) continue
        row.task.reached = t.reached
        delete row.unread
        delete row.text
      }
      write(all)
    },
    closed(tasks: Task[]) {
      const all = read()
      const over = tasks.map(resumable).filter(s => s !== undefined && s in all)
      for (const source of over) delete all[source!]
      if (over.length) write(all)
    },
    left,
    text(id: string, now = Date.now()): string | undefined {
      const row = read()[id]
      return row && now - row.at < INBOX_KEPT_MS ? row.text : undefined
    },
    first(id: string, now = Date.now()): boolean {
      const seen = Object.fromEntries(Object.entries((store.load(RERUN) ?? {}) as Record<string, number>).filter(([, at]) => now - at < RERUN_KEPT_MS))
      if (id in seen) return false
      put(RERUN, { ...seen, [id]: now })
      return true
    },
    take(rows: LeftTurn[] = left()): LeftTurn[] {
      const taken = new Set(rows.map(row => JSON.stringify(row)))
      const all = read()
      for (const [id, { text: _, ...row }] of Object.entries(all)) if (taken.has(JSON.stringify(row))) delete all[id]
      write(all)
      return rows
    },
  }
}
