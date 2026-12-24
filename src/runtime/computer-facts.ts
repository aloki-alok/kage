import { execFile } from 'node:child_process'
import { statfs } from 'node:fs/promises'
import { homedir, uptime } from 'node:os'
import { promisify } from 'node:util'
import type { ComputerFacts } from '../core/app-contract.ts'

const DAY_SECONDS = 86_400
const ASK_MAC_MS = 1500
const MAC_FREE = `ObjC.import('Foundation'); const free = Ref(); $.NSURL.fileURLWithPath($.NSHomeDirectory()).getResourceValueForKeyError(free, 'NSURLVolumeAvailableCapacityForImportantUsageKey', null); ObjC.unwrap(free[0])`

type Disk = { bavail: number; blocks: number; bsize: number }
type Readers = { disk?: () => Promise<Disk>; macFree?: () => Promise<number>; uptime?: () => number }

async function askMac(): Promise<number> {
  if (process.platform !== 'darwin') return NaN
  const { stdout } = await promisify(execFile)('/usr/bin/osascript', ['-l', 'JavaScript', '-e', MAC_FREE], { timeout: ASK_MAC_MS })
  return Number(stdout.trim())
}

export async function computerFacts(read: Readers = {}): Promise<ComputerFacts> {
  const [disk, macFree] = await Promise.allSettled([(read.disk ?? (() => statfs(homedir())))(), (read.macFree ?? askMac)()])
  const upDays = Math.floor((read.uptime ?? uptime)() / DAY_SECONDS)
  if (disk.status === 'rejected') return { upDays }
  const plain = disk.value.bavail * disk.value.bsize
  return { freeBytes: macFree.status === 'fulfilled' && macFree.value > 0 ? macFree.value : plain, totalBytes: disk.value.blocks * disk.value.bsize, upDays }
}
