export type Work<T> = { since?: number; running: string[]; before: string[]; waiting: { task: T; on: string[] }[] }
export const nothingRuns = <T>(w: Work<T>) => !w.running.length && !w.waiting.length
export const noWork = <T>(): Work<T> => ({ running: [], before: [], waiting: [] })

export function endTurn<T>(w: Work<T>, done: T[]): T[] {
  const started = w.running.filter(id => !w.before.includes(id))
  const all = [...w.waiting, ...done.map(task => ({ task, on: [] as string[] }))].map(({ task, on }) => {
    const left = on.filter(id => w.running.includes(id))
    return { task, on: left.length ? left : started }
  })
  w.before = w.running
  w.waiting = all.filter(x => x.on.length)
  return all.filter(x => !x.on.length).map(x => x.task)
}

export function letGo<T>(w: Work<T>): T[] {
  w.running = w.before = []
  w.since = undefined
  return w.waiting.splice(0).map(x => x.task)
}

export const BACKGROUND_MAX_MS = 2 * 3600_000

export function nowRunning<T>(w: Work<T>, ids: string[], now: number) {
  w.running = ids
  w.since = ids.length ? w.since ?? now : undefined
}

export const inBackground = <T>(w: Work<T>, now: number) => w.since !== undefined && now - w.since < BACKGROUND_MAX_MS

export const ownedByNone = <T>(w: Work<T>) => w.running.some(id => w.before.includes(id) && !w.waiting.some(x => x.on.includes(id)))

export const wakesAWaiter = <T>(w: Work<T>) => w.waiting.some(x => x.on.some(id => !w.running.includes(id)))
