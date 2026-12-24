export type Work<T> = { running: string[]; before: string[]; waiting: { task: T; on: string[] }[] }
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
  return w.waiting.splice(0).map(x => x.task)
}
