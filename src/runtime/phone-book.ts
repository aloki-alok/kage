import { randomBytes, randomInt } from 'node:crypto'
import type { ServerResponse } from 'node:http'
import { CLOSED_PAIRING, pairingStep } from '../core/phone-pairing.ts'
import { phoneDevices, type Device } from '../core/phone-devices.ts'
import type { Random } from '../core/phone-secret.ts'
import { phoneStore } from './phone-store.ts'

const SEEN_EVERY_MS = 60_000
const random: Random = { below: limit => randomInt(limit), hex: bytes => randomBytes(bytes).toString('hex') }

type Event = Parameters<typeof pairingStep>[1]
type Open = { responses: Set<ServerResponse>; talks: Set<string> }

function openThings(stopTalk: (id: string) => void) {
  const byDevice = new Map<string, Open>()
  const of = (id: string) => {
    const found = byDevice.get(id) ?? { responses: new Set<ServerResponse>(), talks: new Set<string>() }
    byDevice.set(id, found)
    return found
  }
  function drop(id: string) {
    for (const talk of byDevice.get(id)?.talks ?? []) stopTalk(talk)
    for (const res of byDevice.get(id)?.responses ?? []) res.destroy()
    byDevice.delete(id)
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
  const store = phoneStore(o.dir), open = openThings(o.stopTalk)
  let pairing = CLOSED_PAIRING
  const kept = () => store.read()

  function step(event: Exclude<Event, { kind: 'claim' }>) {
    const next = pairingStep(pairing, event, o.now())
    pairing = next.pairing
    return next.reply
  }

  return {
    ...open,
    on: store.on,
    keep: store.keep,
    problem() { const read = kept(); return 'refused' in read ? read.refused : undefined },
    device(token: string | undefined): Device | undefined {
      const read = kept()
      if ('refused' in read) return undefined
      const used = phoneDevices.use(read.devices, token, o.now())
      const before = read.devices.find(d => d.id === used.device?.id)
      const stale = before && used.device && used.device.seenAt - before.seenAt >= SEEN_EVERY_MS
      if (stale || used.devices.length !== read.devices.length) store.save(used.devices)
      return used.device
    },
    still(id: string) { return this.list().some(d => d.id === id) },
    list() { const read = kept(); return 'refused' in read ? [] : phoneDevices.list(read.devices, o.now()) },
    rename(id: string, name: string): boolean {
      const read = kept()
      const renamed = 'refused' in read ? undefined : phoneDevices.rename(read.devices, id, name)
      if (renamed) store.save(renamed)
      return !!renamed
    },
    remove(id: string) {
      const read = kept()
      if (!('refused' in read)) store.save(phoneDevices.remove(read.devices, id))
      open.drop(id)
    },
    openWindow: () => step({ kind: 'open' }),
    closeWindow: () => step({ kind: 'close' }),
    forgetPairing() { pairing = CLOSED_PAIRING },
    allow: (typed: string) => step({ kind: 'allow', typed }),
    deny: (id: string) => step({ kind: 'refuse', id }),
    ask: (login: string, agent: string | undefined) => step({ kind: 'ask', login, agent: agent ?? '', random }),
    claim(secret: string) {
      const read = kept()
      if ('refused' in read) return undefined
      const next = pairingStep(pairing, { kind: 'claim', secret, devices: read.devices, random }, o.now())
      if (next.reply.kind === 'paired') store.save(next.reply.devices)
      pairing = next.pairing
      return next.reply
    },
    look() {
      const reply = step({ kind: 'look' })
      if (reply.kind !== 'computer') throw new Error('the pairing did not say what it shows')
      return { state: reply.state, triesLeft: reply.triesLeft, waiting: reply.waiting }
    },
  }
}

export type PhoneBook = ReturnType<typeof phoneBook>
