import { randomBytes, randomInt } from 'node:crypto'
import type { ServerResponse } from 'node:http'
import { CLOSED_PAIRING, pairingStep } from '../core/phone-pairing.ts'
import { phoneDevices, type Device } from '../core/phone-devices.ts'
import type { Random } from '../core/phone-secret.ts'
import { phoneStore } from './phone-store.ts'

const SEEN_EVERY_MS = 60_000
const LIST_CHECK_MS = 1000
const UNSAVED = 'Kage could not save when your phones were last here. Check the disk and the Kage folder.'
const random: Random = { below: limit => randomInt(limit), hex: bytes => randomBytes(bytes).toString('hex') }

type Event = Parameters<typeof pairingStep>[1]
type Open = { responses: Set<ServerResponse>; talks: Set<string> }

function seenKeeper(store: ReturnType<typeof phoneStore>, now: () => number) {
  let failedAt: number | undefined
  return {
    failed: () => failedAt === undefined ? undefined : UNSAVED,
    save(devices: Device[]) {
      if (failedAt !== undefined && now() - failedAt < SEEN_EVERY_MS) return
      try {
        store.save(devices)
        failedAt = undefined
      } catch (e) {
        console.error('kage phone: could not save:', (e as Error).message)
        failedAt = now()
      }
    },
  }
}

function deviceList(store: ReturnType<typeof phoneStore>, now: () => number, drop: (id: string) => void) {
  const shutOut = new Set<string>(), seen = seenKeeper(store, now)
  const list = () => { const read = store.read(); return 'refused' in read ? [] : phoneDevices.list(read.devices, now()) }
  return {
    list,
    damaged() { const read = store.read(); return 'refused' in read ? read.refused : undefined },
    problem() { return this.damaged() ?? seen.failed() },
    device(token: string | undefined): Device | undefined {
      const read = store.read()
      if ('refused' in read) return undefined
      const used = phoneDevices.use(read.devices, token, now())
      const before = read.devices.find(d => d.id === used.device?.id)
      const stale = before && used.device && used.device.seenAt - before.seenAt >= SEEN_EVERY_MS
      if (stale || used.devices.length !== read.devices.length) seen.save(used.devices)
      return used.device && !shutOut.has(used.device.id) ? used.device : undefined
    },
    still: (id: string) => !shutOut.has(id) && list().some(d => d.id === id),
    rename(id: string, name: string): boolean {
      const read = store.read()
      const renamed = 'refused' in read ? undefined : phoneDevices.rename(read.devices, id, name)
      if (renamed) store.save(renamed)
      return !!renamed
    },
    remove(id: string) {
      shutOut.add(id)
      drop(id)
      const read = store.read()
      if (!('refused' in read)) store.save(phoneDevices.remove(read.devices, id))
    },
  }
}

function openThings(stopTalk: (id: string) => void, listed: () => string[]) {
  const byDevice = new Map<string, Open>()
  let watch: NodeJS.Timeout | undefined
  function drop(id: string) {
    for (const talk of byDevice.get(id)?.talks ?? []) stopTalk(talk)
    for (const res of byDevice.get(id)?.responses ?? []) res.destroy()
    byDevice.delete(id)
    if (byDevice.size) return
    clearInterval(watch)
    watch = undefined
  }
  function dropUnlisted() {
    const known = new Set(listed())
    for (const id of [...byDevice.keys()]) if (!known.has(id)) drop(id)
  }
  const of = (id: string) => {
    const found = byDevice.get(id) ?? { responses: new Set<ServerResponse>(), talks: new Set<string>() }
    byDevice.set(id, found)
    watch ??= setInterval(dropUnlisted, LIST_CHECK_MS).unref()
    return found
  }
  return {
    drop,
    dropAll: () => { for (const id of [...byDevice.keys()]) drop(id) },
    hold(id: string, res: ServerResponse) {
      const { responses } = of(id)
      responses.add(res)
      res.once('close', () => responses.delete(res))
    },
    talking: (id: string, talk: string) => { of(id).talks.add(talk) },
  }
}

export function phoneBook(o: { dir: string; now: () => number; stopTalk: (id: string) => void }) {
  const store = phoneStore(o.dir)
  const listed = () => { const read = store.read(); return 'refused' in read ? [] : read.devices.map(d => d.id) }
  const open = openThings(o.stopTalk, listed)
  let pairing = CLOSED_PAIRING
  const kept = () => store.read()

  function step(event: Exclude<Event, { kind: 'claim' }>) {
    const next = pairingStep(pairing, event, o.now())
    pairing = next.pairing
    return next.reply
  }

  return {
    ...open,
    ...deviceList(store, o.now, open.drop),
    setup: store.setup,
    openWindow: () => step({ kind: 'open' }),
    closeWindow: () => step({ kind: 'close' }),
    forgetPairing() { pairing = CLOSED_PAIRING },
    allow: (typed: string) => step({ kind: 'allow', typed }),
    deny: (id: string) => step({ kind: 'refuse', id }),
    ask: (login: string, agent: string | undefined) => step({ kind: 'ask', login, agent: agent ?? '', random }),
    claim(secret: string, host: string) {
      const read = kept()
      if ('refused' in read) return undefined
      const next = pairingStep(pairing, { kind: 'claim', secret, devices: read.devices, random }, o.now())
      if (next.reply.kind === 'paired') {
        const before = new Set(read.devices.map(d => d.id))
        store.save(next.reply.devices.map(d => before.has(d.id) ? d : { ...d, host }))
      }
      pairing = next.pairing
      return next.reply
    },
    look() {
      const reply = step({ kind: 'look' })
      if (reply.kind !== 'computer') throw new Error('the pairing did not say what it shows')
      return { state: reply.state, coming: reply.coming, triesLeft: reply.triesLeft, waiting: reply.waiting }
    },
  }
}

export type PhoneBook = ReturnType<typeof phoneBook>
