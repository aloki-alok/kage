export function takeTurns(most: number) {
  let running = 0
  const waiting: (() => void)[] = []
  return async function inTurn<T>(work: () => Promise<T>): Promise<T> {
    if (running >= most) await new Promise<void>(start => { waiting.push(start) })
    else running++
    try { return await work() } finally {
      const next = waiting.shift()
      if (next) next(); else running--
    }
  }
}
