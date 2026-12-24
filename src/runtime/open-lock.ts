import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { takeLock } from './hub-lock.ts'

const openLock = (support: string) => join(tmpdir(), `kage-open-${createHash('sha256').update(support).digest('hex').slice(0, 12)}.lock`)

export async function oneAtATime<T>(support: string, work: () => Promise<T>): Promise<T> {
  let held = await takeLock(openLock(support))
  while (!held) {
    await sleep(200)
    held = await takeLock(openLock(support))
  }
  try { return await work() } finally { await new Promise(done => held.close(done)) }
}
