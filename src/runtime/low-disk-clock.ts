import { diskAlert } from '../core/low-disk.ts'
import { ownerNotice } from '../core/messages.ts'
import { log } from './log.ts'
import type { Job } from './jobs.ts'

const LOW = 'low-disk'

export function lowDiskClock(o: { free: () => Promise<number | undefined>; state: { load(name: string): unknown; save(name: string, value: unknown): void }; notify: (text: string) => Promise<boolean> }): Job {
  return { name: 'low disk', every: 5 * 60_000, run: async () => {
    const free = await o.free()
    if (free === undefined) return
    const r = diskAlert(o.state.load(LOW) === true, free)
    if (r.dm) {
      log('low disk space')
      if (!(await o.notify(ownerNotice('diskLow', r.dm)))) return
    }
    o.state.save(LOW, r.low || undefined)
  } }
}
