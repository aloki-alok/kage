import { phoneComputer } from '../core/phone-knock.ts'
import { reported } from './phone-route.ts'
import type { Computer } from './phone-switch.ts'

const SEEN_FRESH_MS = 60_000
const UNSEEN_FRESH_MS = 2000
const STATUS_MS = 5000

export type Bin = () => string | undefined | Promise<string | undefined>

export function binCache(bin: Bin) {
  let found: string | undefined
  return {
    found: () => found,
    look: async () => found ??= await bin(),
  }
}

export function computerWatch(o: { bin: ReturnType<typeof binCache>; now: () => number }) {
  let seen: { computer: Computer; at: number } | undefined, asking: Promise<Computer> | undefined, login: string | undefined

  async function fresh(): Promise<Computer> {
    const bin = await o.bin.look()
    const computer = phoneComputer(bin ? await reported(bin, ['status', '--json'], STATUS_MS) : undefined)
    seen = { computer, at: o.now() }
    if (!('reason' in computer)) login = computer.login
    return computer
  }

  return {
    fresh,
    login: () => login,
    current(): Promise<Computer> {
      const keeps = seen && !('reason' in seen.computer) ? SEEN_FRESH_MS : UNSEEN_FRESH_MS
      if (seen && o.now() - seen.at < keeps) return Promise.resolve(seen.computer)
      return asking ??= fresh().finally(() => asking = undefined)
    },
  }
}
