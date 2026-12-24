import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import type { Setup } from './phone-switch.ts'
import { phoneDevices, type Device } from '../core/phone-devices.ts'

function replace(file: string, text: string) {
  const tmp = `${file}.new`
  rmSync(tmp, { force: true })
  writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' })
  renameSync(tmp, file)
}

const setupShape = z.object({ wanted: z.boolean(), left: z.boolean().optional(), name: z.string().optional(), movedAt: z.number().optional(), note: z.string().optional() })

function readSetup(file: string): Setup {
  try {
    return setupShape.parse(JSON.parse(readFileSync(file, 'utf8')))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { wanted: false }
    console.error('kage phone: could not read how phones are set up:', (e as Error).message)
    return { wanted: false, left: true }
  }
}

export function phoneStore(dir: string) {
  const list = join(dir, 'phones.json'), marker = join(dir, 'phones.on')
  return {
    read(): { devices: Device[] } | { refused: string } {
      try {
        return phoneDevices.parse(JSON.parse(readFileSync(list, 'utf8')))
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { devices: [] }
        console.error('kage phone: could not read the list of phones:', (e as Error).message)
        return phoneDevices.parse(undefined)
      }
    },
    save(devices: Device[]) {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      replace(list, JSON.stringify(phoneDevices.stored(devices)))
    },
    setup: {
      read: () => readSetup(marker),
      write(setup: Setup) {
        if (!setup.wanted && !setup.left && setup.name === undefined && setup.note === undefined) return rmSync(marker, { force: true })
        mkdirSync(dir, { recursive: true, mode: 0o700 })
        replace(marker, JSON.stringify(setup))
      },
    },
  }
}

export function phonesMayBeReachable(dir: string): boolean {
  const marker = join(dir, 'phones.on')
  if (!existsSync(marker)) return false
  const { wanted, left } = readSetup(marker)
  return wanted || !!left
}
