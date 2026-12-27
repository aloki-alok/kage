import { performance } from 'node:perf_hooks'
import { log } from './log.ts'

const BEAT_MS = 500
const STALL_MS = 1_000
const PAUSED_SHARE = 0.05
const PAUSES_KEPT = 200

type Reading = { ms: number; cpuMs: number; faults: number }
const readProcess = (): Reading => {
  const u = process.resourceUsage()
  return { ms: performance.now(), cpuMs: (u.userCPUTime + u.systemCPUTime) / 1000, faults: u.majorPageFault }
}

const stallLine = (ms: number, busy: number, reads: number) => busy < ms * PAUSED_SHARE
  ? `hub paused ${ms} ms: the Mac slept, was short of memory, or the hub waited for a command (busy ${busy} ms, ${reads} reads from swap or disk)`
  : `hub stalled ${ms} ms: busy ${busy} ms of it, ${reads} reads from swap or disk`

export function stallWatch(o: { read?: () => Reading; say?: (line: string) => void; clock?: () => number } = {}) {
  const read = o.read ?? readProcess, say = o.say ?? log, clock = o.clock ?? Date.now
  const pauses: { from: number; to: number }[] = []
  let last = read()
  const beat = () => {
    const now = read(), late = Math.round(now.ms - last.ms - BEAT_MS), busy = Math.round(now.cpuMs - last.cpuMs)
    if (late >= STALL_MS) say(stallLine(late, busy, now.faults - last.faults))
    if (late >= STALL_MS && busy < late * PAUSED_SHARE && pauses.push({ from: clock() - late, to: clock() }) > PAUSES_KEPT) pauses.shift()
    last = now
  }
  const asleep = (from: number, to: number) => {
    beat()
    return pauses.reduce((ms, p) => ms + Math.max(0, Math.min(p.to, to) - Math.max(p.from, from)), 0)
  }
  return { beat, asleep, start: () => setInterval(beat, BEAT_MS).unref() }
}
