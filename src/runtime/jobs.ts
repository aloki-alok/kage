import { performance } from 'node:perf_hooks'
import { log } from './log.ts'
import type { stallWatch } from './stalls.ts'

export type Job = { name: string; every: number; run: (now: number) => void | Promise<void> }

const HELD_MS = 1_000
type Held = { clock: () => number; say: (name: string, ms: number) => void }
const loggedHeld: Held = { clock: () => performance.now(), say: (name, ms) => log(`job ${name} held the hub ${ms} ms`) }

export function jobRunner(jobs: Job[], start: number, onError = (name: string, e: unknown) => log(`job ${name} failed`, e), held = loggedHeld) {
  const last = new Map(jobs.map(j => [j.name, start]))
  const running = new Set<string>()
  return {
    tick(now: number) {
      for (const j of jobs) {
        if (running.has(j.name) || now - last.get(j.name)! < j.every) continue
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

export function runJobs(jobs: Job[], watch: Pick<ReturnType<typeof stallWatch>, 'start'>) {
  const runner = jobRunner(jobs, Date.now())
  watch.start()
  return setInterval(() => runner.tick(Date.now()), 10_000)
}
