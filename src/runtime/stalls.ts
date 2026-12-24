import { performance } from 'node:perf_hooks'
import { log } from './log.ts'

const BEAT_MS = 500
const STALL_MS = 1_000

type Reading = { ms: number; cpuMs: number; faults: number }
const readProcess = (): Reading => {
  const u = process.resourceUsage()
  return { ms: performance.now(), cpuMs: (u.userCPUTime + u.systemCPUTime) / 1000, faults: u.majorPageFault }
}

export function stallWatch(o: { read?: () => Reading; say?: (line: string) => void } = {}) {
  const read = o.read ?? readProcess, say = o.say ?? log
  let last = read()
  const beat = () => {
    const now = read(), late = Math.round(now.ms - last.ms - BEAT_MS)
    if (late >= STALL_MS) say(`hub stalled ${late} ms: busy ${Math.round(now.cpuMs - last.cpuMs)} ms of it, ${now.faults - last.faults} reads from swap or disk`)
    last = now
  }
  return { beat, start: () => setInterval(beat, BEAT_MS).unref() }
}
