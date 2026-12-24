import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { Stuck } from '../core/install-plan.ts'
import { takeLock } from './hub-lock.ts'

const openLock = (support: string) => join(tmpdir(), `kage-open-${createHash('sha256').update(support).digest('hex').slice(0, 12)}.lock`)

type Failed = { press: string; said: string; at: number }

function failedSince(file: string, press: string, since: number): string | undefined {
  try {
    const last = JSON.parse(readFileSync(file, 'utf8')) as Failed
    return last.press === press && last.at >= since && typeof last.said === 'string' ? last.said : undefined
  } catch { return undefined }
}

export async function oneAtATime<T>(support: string, press: string, work: () => Promise<T>): Promise<T> {
  const since = Date.now(), last = `${openLock(support)}.failed`
  let held = await takeLock(openLock(support)), waited = false
  while (!held) {
    waited = true
    await sleep(200)
    held = await takeLock(openLock(support))
  }
  try {
    const said = waited ? failedSince(last, press, since) : undefined
    if (said !== undefined) throw new Stuck(said)
    return await work()
  } catch (e) {
    if (e instanceof Stuck) writeFileSync(last, JSON.stringify({ press, said: e.message, at: Date.now() }), { mode: 0o600 })
    throw e
  } finally { await new Promise(done => held.close(done)) }
}
