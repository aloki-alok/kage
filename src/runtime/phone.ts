import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import { z } from 'zod'
import type { PhoneVerb, PhoneView } from '../core/app-contract.ts'
import { knock, PHONE_HTTPS_PORT, phoneComputer } from '../core/phone-knock.ts'
import { readBody } from '../connectors/webhook.ts'
import type { Answering } from './app-answers.ts'
import { parsedJson } from './app-reply.ts'
import { phoneBook, type PhoneBook } from './phone-book.ts'
import { phoneDoor } from './phone-door.ts'
import { closeRoute, closeRouteNow, NOT_REMOVED, openRoute, reported, type Trouble } from './phone-route.ts'

const COMPUTER_FRESH_MS = 60_000
const OWNER_BYTES = 4096
const ASKED_MS = 30_000
const START_MS = 5000

type Phone = {
  dir: string; port: number; bin: () => string | undefined; now: () => number; answering: Answering; stopTalk: (id: string) => void
  peer: (socket: Socket) => Promise<boolean>; retryMs: number
}
type Computer = ReturnType<typeof phoneComputer>

const UNREAD = 'Kage could not ask Tailscale who this computer is.'
const NOT_RECORDED = 'Phones are off now, but Kage could not save that, so they turn on again when Kage next starts.'
const STILL_LISTED = 'That phone is shut out for now, but Kage could not save that, so it can get in again after Kage restarts. Remove it again.'
const NOT_REMOVED_AT_STOP = 'Kage could not remove its address from Tailscale when it last stopped.'
const STRANGER = 'A request for phones did not come from Tailscale, so Kage refused it.'
const PORT_BUSY = 'Another program on this computer uses the port Kage needs for phones.'

function why(computer: Computer) {
  const no = knock({ method: 'GET', headers: {} }, computer)
  return no.ok ? UNREAD : no.why
}

function computerWatch(o: Pick<Phone, 'bin' | 'now'>) {
  let at = -Infinity, held: Promise<Computer> | undefined
  const look = async (withinMs: number) => { const bin = o.bin(); return phoneComputer(bin ? await reported(bin, ['status', '--json'], withinMs) : undefined) }
  return (fresh = false, withinMs = ASKED_MS): Promise<Computer> => {
    if (!fresh && held && o.now() - at < COMPUTER_FRESH_MS) return held
    at = o.now()
    return held = look(withinMs)
  }
}

type Switch = { bin: () => string | undefined; computer: ReturnType<typeof computerWatch>; door: ReturnType<typeof phoneDoor>; book: PhoneBook; port: number; stopped: () => boolean }

async function turnOn(o: Switch, withinMs: number): Promise<Trouble | undefined> {
  const bin = o.bin()
  if (!bin) return { problem: 'Tailscale is not on this computer.' }
  const computer = await o.computer(true, withinMs)
  if ('reason' in computer) return { problem: why(computer) }
  if (o.stopped()) return undefined
  let port: number
  try { port = await o.door.listen() } catch (e) {
    console.error('kage phone: could not listen:', (e as Error).message)
    return { problem: PORT_BUSY }
  }
  const trouble = await openRoute({ bin, name: computer.name, port, withinMs, stopped: o.stopped })
  if (trouble && !o.book.on()) o.door.close()
  return trouble
}

async function turnOff(o: Switch): Promise<Trouble | undefined> {
  const port = o.door.port() ?? o.port
  o.door.close()
  const recorded = saved(() => o.book.keep(false))
  const bin = o.bin(), computer = bin ? await o.computer(true) : undefined
  const left = bin && computer && !('reason' in computer) ? await closeRoute(bin, computer.name, port) : { problem: NOT_REMOVED }
  return recorded ? left : { problem: NOT_RECORDED }
}

function saved(write: () => void): boolean {
  try {
    write()
    return true
  } catch (e) {
    console.error('kage phone: could not save:', (e as Error).message)
    return false
  }
}

const ARGS = {
  allow: z.looseObject({ number: z.string().max(20) }),
  deny: z.looseObject({ id: z.string().max(40) }),
  rename: z.looseObject({ id: z.string().max(40), name: z.string().max(200) }),
  remove: z.looseObject({ id: z.string().max(40) }),
}

type Done = { status: number; refused?: string; answer?: PhoneView['answer'] }
const OK: Done = { status: 200 }
const BAD: Done = { status: 400, refused: 'Kage did not understand that.' }

function change(book: PhoneBook, on: boolean, verb: 'open' | 'close' | 'allow' | 'deny' | 'rename' | 'remove', body: unknown): Done {
  if (verb === 'open') {
    if (!on) return { status: 409, refused: 'Turn phones on first.' }
    book.openWindow()
    return OK
  }
  if (verb === 'close') { book.closeWindow(); return OK }
  if (verb === 'allow') {
    const read = ARGS.allow.safeParse(body)
    if (!read.success) return BAD
    const reply = book.allow(read.data.number)
    if (reply.kind === 'wrong') return { ...OK, answer: { kind: reply.kind, left: reply.left } }
    const { kind } = reply
    return kind === 'allowed' || kind === 'expired' || kind === 'too-many-tries' || kind === 'window-closed' || kind === 'not-a-number' ? { ...OK, answer: { kind } } : BAD
  }
  if (verb === 'rename') {
    const read = ARGS.rename.safeParse(body)
    return read.success && book.rename(read.data.id, read.data.name) ? OK : { status: 400, refused: 'Give the phone a name of 40 letters or fewer.' }
  }
  const read = ARGS[verb].safeParse(body)
  if (!read.success) return BAD
  if (verb === 'deny') book.deny(read.data.id)
  else if (!saved(() => book.remove(read.data.id))) return { status: 500, refused: STILL_LISTED }
  return OK
}

function lifecycle(o: Switch, retryMs: number) {
  let trouble: Trouble | undefined, retry: NodeJS.Timeout | undefined, stopped = false
  let turning: Promise<unknown> = Promise.resolve()

  const inTurn = (work: () => Promise<Trouble | undefined>) => {
    const next = turning.then(work).then(found => trouble = found)
    turning = next.catch((e: Error) => console.error('kage phone:', e.message))
    return next
  }

  async function reopen(): Promise<void> {
    const found = await inTurn(async () => stopped || !o.book.on() ? undefined : turnOn(o, START_MS))
    if (found && !stopped && o.book.on()) retry = setTimeout(() => void reopen(), retryMs).unref()
  }

  return {
    trouble: () => trouble,
    stopped: () => stopped,
    reopen,
    on: () => inTurn(async () => {
      const found = await turnOn(o, ASKED_MS)
      if (!found) o.book.keep(true)
      return found
    }),
    off: () => inTurn(() => { clearTimeout(retry); return turnOff(o) }),
    stop() {
      stopped = true
      clearTimeout(retry)
      const port = o.door.port(), bin = port === undefined || !o.book.on() ? undefined : o.bin()
      if (port !== undefined && bin) {
        const note = closeRouteNow(bin, port) ? '' : NOT_REMOVED_AT_STOP
        saved(() => o.book.keep(true, note))
      }
      o.door.close()
    },
  }
}

export function appPhone(o: Phone) {
  let found: string | undefined
  const bin = () => found ??= o.bin()
  const book = phoneBook(o), computer = computerWatch({ bin, now: o.now })
  const door = phoneDoor({ port: o.port, peer: o.peer, book, answering: o.answering, computer })
  const parts: Switch = { bin, computer, door, book, port: o.port, stopped: () => life.stopped() }
  const life = lifecycle(parts, o.retryMs)

  async function view(): Promise<PhoneView> {
    const on = book.on() && door.port() !== undefined
    const seen = on ? await computer() : undefined
    const trouble = life.trouble()
    const problem = book.problem() ?? (seen && 'reason' in seen ? why(seen) : undefined) ?? trouble?.problem ?? book.note() ?? (door.stranger() ? STRANGER : undefined)
    return {
      on, pairing: book.look(), phones: book.list(),
      ...seen && !('reason' in seen) && { address: `https://${seen.name}:${PHONE_HTTPS_PORT}` },
      ...problem !== undefined && { problem },
      ...trouble?.link !== undefined && { link: trouble.link },
    }
  }

  async function handle(req: IncomingMessage, res: ServerResponse, verb: PhoneVerb | 'look') {
    const { json } = o.answering
    if (verb === 'look') return json(res, 200, await view())
    const body = await readBody(req, OWNER_BYTES)
    if (!body) return json(res, 413, { error: 'that request is too large' })
    if (verb === 'on' || verb === 'off') {
      const failed = await (verb === 'on' ? life.on() : life.off())
      return json(res, failed ? 409 : 200, { ...await view(), ...failed && { refused: failed.problem } })
    }
    const { status, refused, answer } = change(book, book.on() && door.port() !== undefined, verb, parsedJson(body.toString('utf8')))
    return json(res, status, refused !== undefined ? { refused } : { ...await view(), ...answer && { answer } })
  }

  const ready: Promise<number | undefined> = book.on()
    ? door.listen().then(port => { void life.reopen(); return port }, (e: Error) => {
      console.error('kage phone: could not listen:', e.message)
      void life.reopen()
      return undefined
    })
    : Promise.resolve(undefined)

  return { handle, ready, close: life.stop }
}
