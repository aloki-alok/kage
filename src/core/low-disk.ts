import type { Line } from './doctor.ts'

const LOW_BYTES = 10e9
const RECOVERED_BYTES = 12e9

const gigabytes = (bytes: number) => `${Math.floor(bytes / 1e9)} GB`
const lowDisk = (free: number) => `This computer has only ${gigabytes(free)} free. If the disk fills, Kage and its bridges can stop without a word. Free some space.`

export function diskAlert(wasLow: boolean, free: number): { low: boolean; dm?: string } {
  const low = free < (wasLow ? RECOVERED_BYTES : LOW_BYTES)
  return low && !wasLow ? { low, dm: lowDisk(free) } : { low }
}

export const diskLine = (free: number): Line => free < LOW_BYTES
  ? { kind: 'note', text: lowDisk(free), app: { say: 'This computer is almost out of disk space. Free some space.' } }
  : { kind: 'ok', text: `disk space: ${gigabytes(free)} free` }
