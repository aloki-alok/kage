import { statfs } from 'node:fs/promises'
import { homedir, uptime } from 'node:os'
import type { ComputerFacts } from '../core/app-contract.ts'

const DAY_SECONDS = 86_400

type Disk = { bavail: number; blocks: number; bsize: number }
type Readers = { disk?: () => Promise<Disk>; uptime?: () => number }

export async function computerFacts(read: Readers = {}): Promise<ComputerFacts> {
  const [disk] = await Promise.allSettled([(read.disk ?? (() => statfs(homedir())))()])
  return {
    ...disk.status === 'fulfilled' && { freeBytes: disk.value.bavail * disk.value.bsize, totalBytes: disk.value.blocks * disk.value.bsize },
    upDays: Math.floor((read.uptime ?? uptime)() / DAY_SECONDS),
  }
}
