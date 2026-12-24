import type { IncomingMessage, ServerResponse } from 'node:http'
import { z } from 'zod'
import type { PhoneVerb, PhoneView } from '../core/app-contract.ts'
import { knock, PHONE_HTTPS_PORT, phoneComputer } from '../core/phone-knock.ts'
import { phoneRoute, serveOff, serveOn } from '../core/phone-serve.ts'
import { readBody } from '../connectors/webhook.ts'
import type { Answering } from './app-answers.ts'
import { parsedJson } from './app-reply.ts'
import { phoneBook, type PhoneBook } from './phone-book.ts'
import { phoneDoor } from './phone-door.ts'
import { tailscaleAsk } from './tailscale.ts'

const COMPUTER_FRESH_MS = 60_000
const OWNER_BYTES = 4096

type Trouble = { problem: string; link?: string }
type Phone = { dir: string; port: number; bin: () => string | undefined; now: () => number; answering: Answering; stopTalk: (id: string) => void }
type Computer = ReturnType<typeof phoneComputer>

const PORT_HELD = `Something else on this computer uses port ${PHONE_HTTPS_PORT} in Tailscale, so Kage changed nothing.`
const UNREAD = `Kage could not read what Tailscale shares on port ${PHONE_HTTPS_PORT}, so it changed nothing.`
const NOT_REMOVED = 'Kage stopped listening to phones, but could not remove its address from Tailscale.'

function why(computer: Computer) {
  const no = knock({ method: 'GET', headers: {} }, computer)
  return no.ok ? UNREAD : no.why
}

const said = (e: unknown) => ['stdout', 'stderr'].map(k => String((e as Record<string, unknown>)[k] ?? '')).join('\n')
const linkIn = (text: string) => /https:\/\/login\.tailscale\.com\/\S+/.exec(text)?.[0]

async function reported(bin: string, args: string[]): Promise<unknown> {
  try {
    return parsedJson(await tailscaleAsk(bin, args) || '{}')
  } catch (e) {
    console.error('kage phone: tailscale', args.join(' '), 'failed:', (e as Error).message)
    return undefined
  }
}

function computerWatch(o: Pick<Phone, 'bin' | 'now'>) {
  let at = -Infinity, held: Promise<Computer> | undefined
  const look = async () => { const bin = o.bin(); return phoneComputer(bin ? await reported(bin, ['status', '--json']) : undefined) }
  return (fresh = false): Promise<Computer> => {
    if (!fresh && held && o.now() - at < COMPUTER_FRESH_MS) return held
    at = o.now()
    return held = look()
  }
}

type Switch = { bin: () => string | undefined; computer: ReturnType<typeof computerWatch>; door: ReturnType<typeof phoneDoor>; book: PhoneBook; port: number }

async function openRoute(bin: string, name: string, port: number): Promise<Trouble | undefined> {
  const route = phoneRoute(await reported(bin, ['serve', 'status', '--json']), name, port)
  if (route.holder === 'unread') return { problem: UNREAD }
  if (route.funnel) return { problem: `Funnel is on for port ${PHONE_HTTPS_PORT}, which would make phones public, so Kage changed nothing.` }
  if (route.holder === 'other') return { problem: PORT_HELD }
  if (route.holder === 'kage') return undefined
  try {
    await tailscaleAsk(bin, serveOn(port))
  } catch (e) {
    console.error('kage phone: tailscale serve failed:', said(e).trim())
    const link = linkIn(said(e))
    return { problem: 'Tailscale did not open the address for phones.', ...link !== undefined && { link } }
  }
}

async function turnOn(o: Switch): Promise<Trouble | undefined> {
  const bin = o.bin()
  if (!bin) return { problem: 'Tailscale is not on this computer.' }
  const computer = await o.computer(true)
  if ('reason' in computer) return { problem: why(computer) }
  let port: number
  try { port = await o.door.listen() } catch (e) {
    console.error('kage phone: could not listen:', (e as Error).message)
    return { problem: 'Another program on this computer uses the port Kage needs for phones.' }
  }
  const trouble = await openRoute(bin, computer.name, port)
  if (!trouble) o.book.keep(true)
  else if (!o.book.on()) o.door.close()
  return trouble
}

async function turnOff(o: Switch): Promise<Trouble | undefined> {
  const bin = o.bin(), port = o.door.port() ?? o.port
  o.book.keep(false)
  o.door.close()
  if (!bin) return { problem: NOT_REMOVED }
  const computer = await o.computer(true)
  if ('reason' in computer) return { problem: NOT_REMOVED }
  const route = phoneRoute(await reported(bin, ['serve', 'status', '--json']), computer.name, port)
  if (route.holder === 'unread') return { problem: NOT_REMOVED }
  if (route.holder !== 'kage') return undefined
  try { await tailscaleAsk(bin, serveOff) } catch (e) {
    console.error('kage phone: tailscale serve off failed:', said(e).trim())
    return { problem: NOT_REMOVED }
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
  else book.remove(read.data.id)
  return OK
}

export function appPhone(o: Phone) {
  const book = phoneBook(o), computer = computerWatch(o)
  const door = phoneDoor({ port: o.port, book, answering: o.answering, computer })
  const parts: Switch = { bin: o.bin, computer, door, book, port: o.port }
  let trouble: Trouble | undefined
  let turning: Promise<unknown> = Promise.resolve()

  const inTurn = (work: () => Promise<Trouble | undefined>) => {
    const next = turning.then(work).then(found => trouble = found)
    turning = next.catch((e: Error) => console.error('kage phone:', e.message))
    return next
  }

  async function view(): Promise<PhoneView> {
    const on = book.on() && door.port() !== undefined
    const seen = on ? await computer() : undefined
    const damaged = book.problem(), problem = damaged ?? (seen && 'reason' in seen ? why(seen) : trouble?.problem)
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
      const found = await inTurn(() => verb === 'on' ? turnOn(parts) : turnOff(parts))
      return json(res, found ? 409 : 200, { ...await view(), ...found && { refused: found.problem } })
    }
    const { status, refused, answer } = change(book, book.on() && door.port() !== undefined, verb, parsedJson(body.toString('utf8')))
    return json(res, status, refused !== undefined ? { refused } : { ...await view(), ...answer && { answer } })
  }

  const ready: Promise<number | undefined> = book.on()
    ? door.listen().catch((e: Error) => {
      console.error('kage phone: could not listen:', e.message)
      trouble = { problem: 'Another program on this computer uses the port Kage needs for phones.' }
      return undefined
    })
    : Promise.resolve(undefined)

  return { handle, ready, close: () => door.close() }
}
