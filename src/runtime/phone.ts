import type { IncomingMessage, ServerResponse } from 'node:http'
import { z } from 'zod'
import type { PhoneVerb, PhoneView } from '../core/app-contract.ts'
import { PHONE_HTTPS_PORT } from '../core/phone-knock.ts'
import { readBody } from '../connectors/webhook.ts'
import type { Answering } from './app-answers.ts'
import { parsedJson } from './app-reply.ts'
import { phoneBook, type PhoneBook } from './phone-book.ts'
import { phoneDoor } from './phone-door.ts'
import { tailscaleRoute } from './phone-route.ts'
import { phoneSwitch, why, type World } from './phone-switch.ts'
import { binCache, computerWatch, type Bin } from './phone-world.ts'

const OWNER_BYTES = 4096

type Phone = {
  dir: string; port: number; bin: Bin; now: () => number; answering: Answering; stopTalk: (id: string) => void
  retryMs: number; watchMs: number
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

const STILL_LISTED = 'That phone is shut out for now, but Kage could not save that, so it can get in again after Kage restarts. Remove it again.'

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

function parts(o: Phone) {
  const bin = binCache(o.bin), book = phoneBook(o), computer = computerWatch({ bin, now: o.now })
  const door = phoneDoor({ port: o.port, book, answering: o.answering, computer, phones: { gate: () => life.gate(), settled: () => life.settled() } })
  const listen = () => door.listen().then(() => true, (e: Error) => {
    console.error('kage phone: could not listen:', e.message)
    return false
  })
  const world: World = {
    door: { ...door, listen }, setup: book.setup, computer: computer.fresh, route: tailscaleRoute(bin), now: o.now, retryMs: o.retryMs, watchMs: o.watchMs,
    later(ms, work) {
      const timer = setTimeout(work, ms).unref()
      return () => clearTimeout(timer)
    },
  }
  const life = phoneSwitch(world)
  return { book, computer, door, life, listen }
}

export function appPhone(o: Phone) {
  const { book, computer, door, life, listen } = parts(o)

  async function view(): Promise<PhoneView> {
    await life.lookAgain()
    const phones = book.list(), words = life.words(Math.max(0, ...phones.map(p => p.addedAt)))
    const seen = life.gate() === undefined ? await computer.current() : undefined
    const broken = seen && why(seen)
    const problem = book.problem() ?? broken ?? words.problem
    return {
      on: seen !== undefined && broken === undefined, wanted: life.wanted(), pairing: book.look(), phones,
      ...seen && !('reason' in seen) && { address: `https://${seen.name}:${PHONE_HTTPS_PORT}` },
      ...problem !== undefined && { problem },
      ...words.link !== undefined && { link: words.link },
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
    const { status, refused, answer } = change(book, life.gate() === undefined, verb, parsedJson(body.toString('utf8')))
    return json(res, status, refused !== undefined ? { refused } : { ...await view(), ...answer && { answer } })
  }

  async function begin(): Promise<number | undefined> {
    if (!life.needsDoor()) return undefined
    await listen()
    void life.start()
    return door.bound()
  }

  return { handle, ready: begin(), close: life.stop }
}
