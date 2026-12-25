import type { Task } from '../core/task.ts'
import { sourceOf } from './limit-pause.ts'
import type { Saved } from './store.ts'

export type OpenTurn = { key: string; at: number; sent?: true; task: Task }
const NAME = 'open-turns'

const resumable = (t: Task) => (t.handoff || t.need ? undefined : t.once ? `once:${t.job}` : sourceOf(t))

export function openTurns(store: Saved) {
  const read = () => (store.load(NAME) ?? {}) as Record<string, OpenTurn>
  const write = (all: Record<string, OpenTurn>) => store.save(NAME, Object.keys(all).length ? all : undefined)
  function note(key: string, task: Task, now: number, sent?: true) {
    const source = resumable(task)
    if (!source) return
    const all = read(), had = all[source]
    const { said: _, ...shell } = task
    all[source] = { key, at: had?.at ?? now, ...(sent ?? had?.sent ?? task.resumed) && { sent: true as const }, task: { ...shell, content: '' } }
    write(all)
  }
  return {
    opened: (key: string, task: Task, now: number) => note(key, task, now),
    sent: (key: string, task: Task, now: number) => note(key, task, now, true),
    closed(tasks: Task[]) {
      const all = read()
      const over = tasks.map(resumable).filter(s => s !== undefined && s in all)
      for (const source of over) delete all[source!]
      if (over.length) write(all)
    },
    left: (): OpenTurn[] => Object.values(read()),
    take(left = Object.values(read())): OpenTurn[] {
      this.closed(left.map(row => row.task))
      return left
    },
  }
}
