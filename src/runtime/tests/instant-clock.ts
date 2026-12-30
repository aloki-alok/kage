import type { Clock } from '../tools/browser-settle.ts'

export function instantClock(): Clock {
  let ms = 0
  return { now: () => ms, wait: async more => { ms += more }, timeUp: () => new Promise(() => undefined) }
}
