import { performance } from 'node:perf_hooks'
import { log } from './log.ts'
import type { stallWatch } from './stalls.ts'

const SETTLE_MS = 3 * 60_000
const NAP_MS = 30_000
const MOST_WAITS = 180
export const settledAt = (asleep: (from: number, to: number) => number, now: number) => asleep(now - SETTLE_MS, now) < NAP_MS

export type Job = { name: string; every: number; settled?: true; run: (now: number) => void | Promise<void> }

const HELD_MS = 1_000
type Held = { clock: () => number; say: (name: string, ms: number) => void }
const loggedHeld: Held = { clock: () => performance.now(), say: (name, ms) => log(`job ${name} held the hub ${ms} ms`) }

export function jobRunner(jobs: Job[], start: number, onError = (name: string, e: unknown) => log(`job ${name} failed`, e), held = loggedHeld, settled = (_now: number) => true) {
  const last = new Map(jobs.map(j => [j.name, start]))
  const running = new Set<string>(), waits = new Map<string, number>()
  const waitsForSettled = (j: Job, now: number) => {
    const n = waits.get(j.name) ?? 0
    const wait = !!j.settled && n < MOST_WAITS && !settled(now)
    waits.set(j.name, wait ? n + 1 : 0)
    return wait
  }
  return {
    tick(now: number) {
      for (const j of jobs) {
        if (running.has(j.name) || now - last.get(j.name)! < j.every || waitsForSettled(j, now)) continue
        last.set(j.name, now)
        const began = held.clock()
        try {
          const p = j.run(now)
          if (p) {
            running.add(j.name)
            p.catch(e => onError(j.name, e)).finally(() => running.delete(j.name))
          }
        } catch (e) { onError(j.name, e) }
        const ms = Math.round(held.clock() - began)
        if (ms >= HELD_MS) held.say(j.name, ms)
      }
    },
  }
}

export function runJobs(jobs: Job[], watch: Pick<ReturnType<typeof stallWatch>, 'start' | 'asleep'>) {
  const runner = jobRunner(jobs, Date.now(), undefined, undefined, now => settledAt(watch.asleep, now))
  watch.start()
  return setInterval(() => runner.tick(Date.now()), 10_000)
}
