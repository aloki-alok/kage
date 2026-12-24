import type { Task } from './task.ts'

const QUIET_MS = 30 * 60_000
const STEP_QUIET_MS = 2 * 3600_000

export type WatchedTurn = { key: string; turn: string; beat: number; waiting: boolean; working: boolean; tasks: Task[] }

const ASLEEP_MS = 5 * 60_000

type Watch = { turn: string; beat: number; ms: number; told?: true }

export function quietTurns(report: (tasks: Task[], ms: number, key: string) => void) {
  const reported = new WeakSet<Task>()
  const watches = new Map<string, Watch>()
  let lastPass: number | undefined
  return (turns: WatchedTurn[], now: number, paused: boolean) => {
    const passed = lastPass === undefined || now - lastPass > ASLEEP_MS ? 0 : now - lastPass
    lastPass = now
    const open = new Set(turns.map(t => t.key))
    for (const key of watches.keys()) if (!open.has(key)) watches.delete(key)
    for (const t of turns) {
      const watch = watches.get(t.key)
      if (!watch || watch.turn !== t.turn) { watches.set(t.key, { turn: t.turn, beat: t.beat, ms: 0 }); continue }
      if (watch.beat !== t.beat || t.waiting || paused) { watch.beat = t.beat; watch.ms = 0; continue }
      watch.ms += passed
      if (watch.told || watch.ms < (t.working ? STEP_QUIET_MS : QUIET_MS)) continue
      watch.told = true
      const fresh = t.tasks.filter(x => !reported.has(x))
      for (const x of fresh) reported.add(x)
      if (fresh.length) report(fresh, watch.ms, t.key)
    }
  }
}
