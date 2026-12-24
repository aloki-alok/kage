import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { phoneDevices, type Device } from '../core/phone-devices.ts'

function replace(file: string, text: string) {
  const tmp = `${file}.new`
  rmSync(tmp, { force: true })
  writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' })
  renameSync(tmp, file)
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
    on: () => existsSync(marker),
    note: () => existsSync(marker) ? readFileSync(marker, 'utf8') || undefined : undefined,
    keep(on: boolean, note = '') {
      if (!on) return rmSync(marker, { force: true })
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      replace(marker, note)
    },
  }
}
