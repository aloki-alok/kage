import { performance } from 'node:perf_hooks'
import { log } from './log.ts'

const BEAT_MS = 500
const STALL_MS = 1_000
const PAUSED_SHARE = 0.05

type Reading = { ms: number; cpuMs: number; faults: number }
const readProcess = (): Reading => {
  const u = process.resourceUsage()
  return { ms: performance.now(), cpuMs: (u.userCPUTime + u.systemCPUTime) / 1000, faults: u.majorPageFault }
}

const stallLine = (ms: number, busy: number, reads: number) => busy < ms * PAUSED_SHARE
  ? `hub paused ${ms} ms: the Mac slept, was short of memory, or the hub waited for a command (busy ${busy} ms, ${reads} reads from swap or disk)`
  : `hub stalled ${ms} ms: busy ${busy} ms of it, ${reads} reads from swap or disk`

export function stallWatch(o: { read?: () => Reading; say?: (line: string) => void } = {}) {
  const read = o.read ?? readProcess, say = o.say ?? log
  let last = read()
  const beat = () => {
    const now = read(), late = Math.round(now.ms - last.ms - BEAT_MS)
    if (late >= STALL_MS) say(stallLine(late, Math.round(now.cpuMs - last.cpuMs), now.faults - last.faults))
    last = now
  }
  return { beat, start: () => setInterval(beat, BEAT_MS).unref() }
}
