import { PHONE_HTTPS_PORT, phoneComputer, whyNot } from '../core/phone-knock.ts'
import type { PhoneBook } from './phone-book.ts'
import type { phoneDoor } from './phone-door.ts'
import { closeRoute, closeRouteNow, NOT_REMOVED, openRoute, reported, type Trouble } from './phone-route.ts'

const SEEN_FRESH_MS = 60_000
const UNSEEN_FRESH_MS = 2000
const ASKED_MS = 30_000
const CHECK_MS = 5000
const LOOK_AGAIN_MS = 2000
const ANSWER_MS = 1000

const UNREAD = 'Kage could not ask Tailscale who this computer is.'
const PORT_BUSY = 'Another program on this computer uses the port Kage needs for phones.'
const NOT_RECORDED = 'Phones are off now, but Kage could not save that, so they turn on again when Kage next starts.'
const STILL_REMOVING = 'Phones are off. Kage is still removing its address from Tailscale.'
const NOT_REMOVED_AT_STOP = 'Kage could not remove its address from Tailscale when it last stopped.'
const renamedTo = (name: string) => `This computer's name in Tailscale changed, so your phones need the new address, https://${name}:${PHONE_HTTPS_PORT}. Add each phone again there.`

type Computer = ReturnType<typeof phoneComputer>

export function computerWatch(o: { bin: () => string | undefined; now: () => number }) {
  let seen: { computer: Computer; at: number } | undefined, asking: Promise<Computer> | undefined, login: string | undefined

  async function fresh(withinMs = ASKED_MS): Promise<Computer> {
    const bin = o.bin()
    const computer = phoneComputer(bin ? await reported(bin, ['status', '--json'], withinMs) : undefined)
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
      return asking ??= fresh(CHECK_MS).finally(() => asking = undefined)
    },
  }
}

export function why(computer: Computer) {
  return 'reason' in computer ? whyNot(computer.reason) : computer.userspace ? whyNot('userspace') : UNREAD
}

export function saved(write: () => void): boolean {
  try {
    write()
    return true
  } catch (e) {
    console.error('kage phone: could not save:', (e as Error).message)
    return false
  }
}

type Parts = { bin: () => string | undefined; computer: ReturnType<typeof computerWatch>; door: ReturnType<typeof phoneDoor>; book: PhoneBook; port: number; now: () => number; retryMs: number; watchMs: number }
type Turn = { withinMs: number; gone: () => boolean }

const listening = (door: Parts['door']) => door.listen().catch((e: Error) => {
  console.error('kage phone: could not listen:', e.message)
  return undefined
})

async function removeRoute(o: Parts, computer: Computer): Promise<Trouble | undefined> {
  const bin = o.bin()
  if (!bin || 'reason' in computer) return { problem: NOT_REMOVED }
  return closeRoute(bin, computer.name, o.door.port() ?? o.port)
}

async function turnOn(o: Parts, { withinMs, gone }: Turn, opened: (name: string) => void): Promise<Trouble | undefined> {
  const bin = o.bin()
  if (!bin) return { problem: 'Tailscale is not on this computer.' }
  const computer = await o.computer.fresh(withinMs)
  if (gone()) return undefined
  const port = await listening(o.door)
  if (port === undefined) {
    if (!('reason' in computer)) await removeRoute(o, computer)
    return { problem: PORT_BUSY }
  }
  if (gone()) return undefined
  if ('reason' in computer) return { problem: why(computer) }
  const trouble = computer.userspace
    ? { problem: why(computer), unsafe: true }
    : await openRoute({ bin, name: computer.name, port, withinMs, stopped: gone })
  if (trouble?.unsafe) {
    await removeRoute(o, computer)
    o.door.close()
  }
  if (!trouble && !gone()) opened(computer.name)
  return trouble
}

function inOrder() {
  let trouble: Trouble | undefined, turning: Promise<unknown> = Promise.resolve()
  return {
    trouble: () => trouble,
    say: (problem: string) => { trouble = { problem } },
    run(work: () => Promise<Trouble | undefined>) {
      const next = turning.then(work).then(found => trouble = found)
      turning = next.catch((e: Error) => console.error('kage phone:', e.message))
      return next
    },
  }
}

const within = <T>(ms: number, work: Promise<T>) => new Promise<{ done: T } | undefined>((done, fail) => {
  const timer = setTimeout(() => done(undefined), ms)
  work.then(value => done({ done: value }), fail).finally(() => clearTimeout(timer))
})

async function switchOff(o: Parts, queue: ReturnType<typeof inOrder>): Promise<Trouble | undefined> {
  o.door.shut()
  const recorded = saved(() => o.book.keep(false))
  const removal = queue.run(async () => {
    const left = await removeRoute(o, await o.computer.fresh())
    if (!left) o.door.close()
    return left
  })
  const answered = await within(ANSWER_MS, removal)
  if (!answered) queue.say(STILL_REMOVING)
  return recorded ? answered?.done : { problem: NOT_RECORDED }
}

function takeDown(o: Parts) {
  const port = o.door.port(), on = o.book.on()
  const bin = port !== undefined && (on || o.door.isShut()) ? o.bin() : undefined
  if (port !== undefined && bin) {
    const note = closeRouteNow(bin, port) ? '' : NOT_REMOVED_AT_STOP
    if (on) saved(() => o.book.keep(true, note))
  }
  o.door.close()
}

function nameWatch() {
  let name: string | undefined, renamed: string | undefined
  return {
    renamed: () => renamed,
    quiet: () => { renamed = undefined },
    forget: () => { name = renamed = undefined },
    opened(now: string) {
      if (name !== undefined && name !== now) renamed = renamedTo(now)
      name = now
    },
  }
}

export function phoneSwitch(o: Parts) {
  const queue = inOrder()
  let era = 0, stopped = false, timer: NodeJS.Timeout | undefined, checking: Promise<unknown> | undefined, checkedAt = -Infinity
  const names = nameWatch()

  const since = (mine: number) => () => stopped || mine !== era
  const turn = (withinMs: number, gone: () => boolean) => turnOn(o, { withinMs, gone }, names.opened)

  function later(ms: number) {
    clearTimeout(timer)
    if (!stopped && o.book.on()) timer = setTimeout(() => void check(), ms).unref()
  }

  function check(): Promise<unknown> {
    if (stopped || !o.book.on()) return Promise.resolve()
    const gone = since(era)
    return checking ??= queue.run(async () => gone() ? queue.trouble() : turn(CHECK_MS, gone)).then(found => {
      checkedAt = o.now()
      later(found ? o.retryMs : o.watchMs)
    }).finally(() => checking = undefined)
  }

  async function on(): Promise<Trouble | undefined> {
    const gone = since(++era)
    names.forget()
    return queue.run(async () => {
      const found = await turn(ASKED_MS, gone)
      if (gone()) return found
      if (found) {
        if (!o.book.on()) o.door.close()
        return found
      }
      o.book.keep(true)
      checkedAt = o.now()
      later(o.watchMs)
      return undefined
    })
  }

  function off(): Promise<Trouble | undefined> {
    era++
    clearTimeout(timer)
    names.quiet()
    checking = undefined
    return switchOff(o, queue)
  }

  return {
    on, off, check,
    stop() {
      stopped = true
      clearTimeout(timer)
      takeDown(o)
    },
    trouble: () => queue.trouble(),
    renamed: names.renamed,
    lookAgain: async () => { if (o.now() - checkedAt >= LOOK_AGAIN_MS) await within(ANSWER_MS, check()) },
  }
}
