import { ownerOf, type Owner, type phoneComputer, sameAccount, whyNot } from '../core/phone-knock.ts'
import { change, changeOnlyIfSaved, ensureRouteOnDisk, hasUnreadableRecord, holdPort, markRouteGone, markRouteUp, mayBeUpFor, mayRemoveRouteOf, routeMayBeUp, routePort, unwritten, writeSetup } from './phone-record.ts'
import { WORDS } from './phone-words.ts'

export type Trouble = { problem: string; link?: string; heldPort?: number }
export type Reached = { leads: boolean; ran?: boolean; trouble?: Trouble; unsafe?: boolean }
export type Setup = { wanted: boolean; port?: number; mayBeUp?: Owner[]; note?: string }
export type Computer = ReturnType<typeof phoneComputer>

export type World = {
  door: { listen(port: number): Promise<boolean>; close(): void; drop(): void; held(): boolean; port(): number | undefined }
  ports(remembered: number | undefined, mayBeUp: boolean): Promise<number[]>
  setup: { read(): Setup; write(setup: Setup): void }
  computer(): Promise<Computer>
  route: {
    present(): Promise<boolean>
    open(name: string, port: number, record: () => boolean, replacing?: number): Promise<Reached>
    close(name: string, port: number): Promise<Reached>
    closeNow(may: (owner: Owner) => boolean, port: number): Reached & { owner?: Owner }
    abort(): void
  }
  now(): number
  later(ms: number, work: () => void): () => void
  retryMs: number
  watchMs: number
  onMs: number
}

const AWAY: string[] = [WORDS.signedAway, WORDS.taggedAway]
const LOOK_AGAIN_MS = 2000
const ANSWER_MS = 1000

export function why(computer: Computer) {
  if ('reason' in computer) return whyNot(computer.reason)
  return computer.userspace ? whyNot('userspace') : undefined
}

type State = {
  setup: Setup; written: Setup; ok: boolean; ended: boolean; opening: boolean; asks: number
  fault?: Trouble; openedAs?: string; checking?: Promise<unknown>; turn: Promise<unknown>; checkedAt: number; cancel: () => void
}
type Machine = { w: World; s: State }

function firstState(kept: Setup): State {
  return { setup: kept, written: kept, ok: false, ended: false, opening: false, asks: 0, turn: Promise.resolve(), checkedAt: -Infinity, cancel: () => {} }
}

const idle = (s: State) => !s.setup.wanted && !routeMayBeUp(s) && !unwritten(s)
const offNotSaved = (s: State) => !s.setup.wanted && s.written.wanted

async function stillSignedInAs({ w, s }: Machine, owner: Owner): Promise<boolean> {
  const now = ownerOf(await w.computer())
  return !s.ended && !!now && sameAccount(owner, now)
}

async function removeRoute(m: Machine, computer: Computer): Promise<Trouble | undefined> {
  const { w, s } = m, owner = ownerOf(computer), port = routePort(m)
  const tagged = 'reason' in computer && computer.reason === 'computer-tagged'
  const away = routeMayBeUp(s) ? { problem: tagged ? WORDS.taggedAway : WORDS.signedAway } : undefined
  if (!owner || port === undefined || !mayRemoveRouteOf(m, owner)) return away
  const got = await w.route.close(owner.name, port)
  const recorded = mayBeUpFor(s, owner)
  if (!got.leads && await stillSignedInAs(m, owner)) markRouteGone(m, owner)
  return got.trouble ?? (recorded ? undefined : away)
}

async function serve(m: Machine, owner: Owner, port: number, replacing?: number): Promise<Trouble | undefined> {
  const { w, s } = m
  let unsaved = false
  s.opening = true
  const got = await w.route.open(owner.name, port, () => {
    if (!s.setup.wanted || s.ended) return false
    unsaved = !ensureRouteOnDisk(m, owner)
    return !unsaved
  }, replacing).finally(() => s.opening = false)
  const now = ownerOf(await w.computer())
  if (s.ended) return undefined
  if (now && !sameAccount(owner, now)) {
    if (got.ran) markRouteUp(m, now)
  } else if (now && !got.leads) markRouteGone(m, owner)
  if (got.unsafe) await removeRoute(m, await w.computer())
  if (got.trouble) return got.trouble
  if (unsaved) return { problem: WORDS.notSavedOpen }
  s.openedAs = owner.name
  return undefined
}

async function open(m: Machine, replacing?: number): Promise<Trouble | undefined> {
  const { w, s } = m, stillWanted = () => s.setup.wanted && !s.ended
  if (!await w.route.present()) return { problem: WORDS.noTailscale }
  const computer = await w.computer()
  if (!stillWanted()) return undefined
  if (!await holdPort(m)) {
    await removeRoute(m, computer)
    return { problem: routeMayBeUp(s) ? WORDS.portTaken : WORDS.portBusy }
  }
  if (!stillWanted()) return undefined
  const no = why(computer)
  if ('reason' in computer || no !== undefined) {
    if (!('reason' in computer)) await removeRoute(m, computer)
    return { problem: no! }
  }
  return serve(m, { id: computer.id, login: computer.login, name: computer.name }, w.door.port()!, replacing)
}

async function remove(m: Machine): Promise<Trouble | undefined> {
  const { s } = m
  if (!routeMayBeUp(s)) return undefined
  const held = await holdPort(m)
  if (!held && hasUnreadableRecord(s)) {
    change(m, { mayBeUp: [] })
    return undefined
  }
  const trouble = await removeRoute(m, await m.w.computer())
  if (!held && routeMayBeUp(s)) return { problem: WORDS.portTaken }
  return trouble ?? (routeMayBeUp(s) ? { problem: WORDS.signedAway } : undefined)
}

function schedule(m: Machine) {
  const { w, s } = m
  s.cancel()
  if (s.ended || idle(s)) return
  const soon = unwritten(s) || (s.fault && !AWAY.includes(s.fault.problem))
  s.cancel = w.later(soon ? Math.min(w.retryMs, w.watchMs) : w.watchMs, () => void check(m))
}

async function reconcile(m: Machine, replacing?: number): Promise<Trouble | undefined> {
  const { w, s } = m
  if (s.ended) return undefined
  if (unwritten(s)) writeSetup(m)
  const asked = s.setup.wanted, asks = s.asks
  let found: Trouble | undefined
  try {
    found = asked ? await open(m, replacing) : await remove(m)
  } catch (e) {
    console.error('kage phone:', (e as Error).message)
    found = { problem: WORDS.broke }
  }
  if (s.ended || s.asks !== asks) return found
  s.ok = !found
  s.fault = found
  s.checkedAt = w.now()
  if (!s.setup.wanted && !routeMayBeUp(s)) w.door.close()
  schedule(m)
  return found
}

function run(m: Machine, replacing?: number): Promise<Trouble | undefined> {
  const next = m.s.turn.then(() => reconcile(m, replacing))
  m.s.turn = next
  return next
}

function go(m: Machine, replacing?: number): Promise<Trouble | undefined> {
  const { s } = m, next = run(m, replacing)
  const checking: Promise<unknown> = next.finally(() => { if (s.checking === checking) s.checking = undefined })
  s.checking = checking
  return next
}

function check(m: Machine): Promise<unknown> {
  const { s } = m
  if (s.ended || idle(s)) return Promise.resolve()
  return s.checking ?? go(m)
}

export const within = <T>(ms: number, work: Promise<T>) => new Promise<{ done: T } | undefined>(done => {
  const timer = setTimeout(() => done(undefined), ms)
  void work.then(value => done({ done: value })).finally(() => clearTimeout(timer))
})

async function on(m: Machine, replacing?: number): Promise<Trouble | undefined> {
  const { w, s } = m, was = s.setup.wanted
  if (!changeOnlyIfSaved(m, { wanted: true, note: undefined }) && !was) return { problem: WORDS.notSavedOn }
  if (!was) {
    s.asks++
    s.ok = false
    s.fault = undefined
  }
  return (await within(w.onMs, go(m, replacing)))?.done
}

async function off(m: Machine): Promise<Trouble | undefined> {
  const { w, s } = m
  s.asks++
  s.cancel()
  change(m, { wanted: false, note: undefined })
  w.door.drop()
  s.fault = undefined
  if (!routeMayBeUp(s)) w.door.close()
  const answered = await within(ANSWER_MS, go(m))
  return offNotSaved(s) ? { problem: WORDS.notSavedOff } : answered?.done
}

function stop(m: Machine) {
  const { w, s } = m
  if (s.ended) return
  s.ended = true
  s.cancel()
  w.route.abort()
  const port = routePort(m)
  if (routeMayBeUp(s) && port !== undefined) {
    const got = w.route.closeNow(owner => mayRemoveRouteOf(m, owner), port)
    if (got.owner && !got.leads && !s.opening) markRouteGone(m, got.owner)
    change(m, { note: got.leads ? WORDS.notRemovedAtStop : undefined })
  } else if (unwritten(s)) {
    writeSetup(m)
  }
  w.door.close()
}

function pending(s: State) {
  if (s.ended) return undefined
  if (s.setup.wanted) return s.ok ? undefined : WORDS.turningOn
  return routeMayBeUp(s) ? WORDS.stillRemoving : undefined
}

type Paired = { host?: string }

function newAddress(s: State, phones: Paired[]): string | undefined {
  const hosts = phones.flatMap(phone => phone.host ?? [])
  if (!s.setup.wanted || s.openedAs === undefined || !hosts.length || hosts.includes(s.openedAs)) return undefined
  return WORDS.moved(s.openedAs)
}

function words({ s }: Machine, phones: Paired[]): { problem?: string; link?: string; heldPort?: number; moved?: true } {
  if (offNotSaved(s)) return { problem: WORDS.notSavedOff }
  if (s.fault) return { ...s.fault }
  const soon = pending(s), moved = newAddress(s, phones)
  const problem = soon ?? moved ?? s.setup.note
  return { ...problem !== undefined && { problem }, ...soon === undefined && moved !== undefined && { moved: true as const } }
}

export function phoneSwitch(w: World) {
  const m: Machine = { w, s: firstState(w.setup.read()) }, { s } = m
  return {
    on: (replacing?: number) => on(m, replacing),
    off: () => off(m),
    check: () => check(m),
    stop: () => stop(m),
    start: () => check(m),
    hold: () => holdPort(m),
    gate: () => !s.setup.wanted ? 'phones-off' as const : !s.ok || !w.door.held() ? 'phones-stuck' as const : undefined,
    wanted: () => s.setup.wanted,
    needsDoor: () => s.setup.wanted || routeMayBeUp(s),
    settled: () => s.setup.wanted && !s.ok ? s.turn : Promise.resolve(),
    words: (phones: Paired[]) => words(m, phones),
    async lookAgain() { if (w.now() - s.checkedAt >= LOOK_AGAIN_MS) await within(ANSWER_MS, check(m)) },
  }
}
