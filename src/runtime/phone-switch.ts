import { ownerOf, type Owner, type phoneComputer, sameAccount, whyNot } from '../core/phone-knock.ts'
import { WORDS } from './phone-words.ts'

export type Trouble = { problem: string; link?: string }
export type Reached = { leads: boolean; trouble?: Trouble; unsafe?: boolean }
export type Setup = { wanted: boolean; port?: number; made?: Owner[]; name?: string; movedAt?: number; note?: string }
export type Computer = ReturnType<typeof phoneComputer>

export type World = {
  door: { listen(port: number): Promise<boolean>; close(): void; drop(): void; held(): boolean; port(): number | undefined }
  ports(remembered: number | undefined, made: boolean): Promise<number[]>
  setup: { read(): Setup; write(setup: Setup): void }
  computer(): Promise<Computer>
  route: {
    present(): Promise<boolean>
    open(name: string, port: number, record: () => boolean): Promise<Reached>
    close(name: string, port: number): Promise<Reached>
    closeNow(may: (owner: Owner) => boolean, storedName: string, port: number): Reached & { owner?: Owner }
    abort(): void
  }
  now(): number
  later(ms: number, work: () => void): () => void
  retryMs: number
  watchMs: number
  onMs: number
}

const LOOK_AGAIN_MS = 2000
const ANSWER_MS = 1000

export function why(computer: Computer) {
  if ('reason' in computer) return whyNot(computer.reason)
  return computer.userspace ? whyNot('userspace') : undefined
}

type State = {
  kept: Setup; wanted: boolean; ok: boolean; ended: boolean; opening: boolean; asks: number
  fault?: Trouble; unsaved?: string; checking?: Promise<unknown>; turn: Promise<unknown>; checkedAt: number; cancel: () => void
}
type Machine = { w: World; s: State }

function firstState(kept: Setup): State {
  return { kept, wanted: kept.wanted, ok: false, ended: false, opening: false, asks: 0, turn: Promise.resolve(), checkedAt: -Infinity, cancel: () => {} }
}

const made = (s: State) => s.kept.made ?? []
const madeBy = (s: State, owner: Owner) => made(s).some(m => sameAccount(m, owner))
const routeMayBeUp = (s: State) => made(s).length > 0
const mayClose = ({ w, s }: Machine, owner: Owner) => routeMayBeUp(s) && (w.door.held() || madeBy(s, owner))

function save({ w, s }: Machine, change: Partial<Setup>): boolean {
  const next = { ...s.kept, wanted: s.wanted, ...change }
  try {
    w.setup.write(next)
  } catch (e) {
    console.error('kage phone: could not save:', (e as Error).message)
    return false
  }
  s.kept = next
  s.unsaved = undefined
  return true
}

function record(m: Machine, owner: Owner): boolean {
  const { s } = m
  if (made(s).some(x => x.login === owner.login && x.name === owner.name)) return true
  return save(m, { made: [...made(s).filter(x => !sameAccount(x, owner)), owner] })
}

function remember(m: Machine, owner: Owner) {
  const { s } = m
  s.kept = { ...s.kept, made: [...made(s).filter(x => !sameAccount(x, owner)), owner] }
  save(m, {})
}

function forget(m: Machine, owner: Owner) {
  const { s } = m
  if (!madeBy(s, owner)) return
  s.kept = { ...s.kept, made: made(s).filter(x => !sameAccount(x, owner)) }
  save(m, {})
}

async function hold(m: Machine): Promise<boolean> {
  const { w, s } = m
  if (w.door.held()) return true
  for (const port of await w.ports(s.kept.port, routeMayBeUp(s))) {
    if (s.ended) return false
    if (!await w.door.listen(port)) continue
    const bound = w.door.port()
    if (bound !== s.kept.port) {
      s.kept = { ...s.kept, port: bound }
      save(m, {})
    }
    return true
  }
  return false
}

const portOf = ({ w, s }: Machine) => w.door.port() ?? s.kept.port

async function stillSignedInAs({ w, s }: Machine, owner: Owner): Promise<boolean> {
  const now = ownerOf(await w.computer())
  return !s.ended && !!now && sameAccount(owner, now)
}

async function removeRoute(m: Machine, computer: Computer): Promise<Trouble | undefined> {
  const { w, s } = m, owner = ownerOf(computer), port = portOf(m)
  const away = routeMayBeUp(s) ? { problem: WORDS.signedAway } : undefined
  if (!owner || port === undefined || !mayClose(m, owner)) return away
  const got = await w.route.close(owner.name, port)
  const recorded = madeBy(s, owner)
  if (!got.leads && await stillSignedInAs(m, owner)) forget(m, owner)
  return got.trouble ?? (recorded ? undefined : away)
}

function opened(m: Machine, name: string): Trouble | undefined {
  const { w, s } = m, before = s.kept.name
  if (name !== before && !save(m, { name, ...before !== undefined && { movedAt: w.now() } })) return { problem: WORDS.notSavedOpen }
  return undefined
}

async function serve(m: Machine, owner: Owner, port: number): Promise<Trouble | undefined> {
  const { w, s } = m
  let unsaved = false
  s.opening = true
  const got = await w.route.open(owner.name, port, () => {
    if (!s.wanted || s.ended) return false
    unsaved = !record(m, owner)
    return !unsaved
  }).finally(() => s.opening = false)
  const now = ownerOf(await w.computer())
  if (s.ended) return undefined
  if (now && !sameAccount(owner, now)) remember(m, now)
  else if (now && !got.leads) forget(m, owner)
  if (got.unsafe) await removeRoute(m, await w.computer())
  if (got.trouble) return got.trouble
  if (unsaved) return { problem: WORDS.notSavedOpen }
  return opened(m, owner.name)
}

async function open(m: Machine): Promise<Trouble | undefined> {
  const { w, s } = m, stillWanted = () => s.wanted && !s.ended
  if (!await w.route.present()) return { problem: WORDS.noTailscale }
  const computer = await w.computer()
  if (!stillWanted()) return undefined
  if (!await hold(m)) {
    await removeRoute(m, computer)
    return { problem: routeMayBeUp(s) ? WORDS.portTaken : WORDS.portBusy }
  }
  if (!stillWanted()) return undefined
  const no = why(computer)
  if ('reason' in computer || no !== undefined) {
    if (!('reason' in computer)) await removeRoute(m, computer)
    return { problem: no! }
  }
  return serve(m, { login: computer.login, name: computer.name }, w.door.port()!)
}

async function remove(m: Machine): Promise<Trouble | undefined> {
  const { w, s } = m
  if (!routeMayBeUp(s)) {
    if (s.unsaved) save(m, {})
    return undefined
  }
  const held = await hold(m)
  if (!held && made(s).some(x => !x.login)) {
    save(m, { made: [] })
    return undefined
  }
  const trouble = await removeRoute(m, await w.computer())
  if (!held && routeMayBeUp(s)) return { problem: WORDS.portTaken }
  return trouble ?? (routeMayBeUp(s) ? { problem: WORDS.signedAway } : undefined)
}

function schedule(m: Machine) {
  const { w, s } = m
  s.cancel()
  if (s.ended || (!s.wanted && !routeMayBeUp(s))) return
  const soon = s.fault && s.fault.problem !== WORDS.signedAway
  s.cancel = w.later(soon ? Math.min(w.retryMs, w.watchMs) : w.watchMs, () => void check(m))
}

async function reconcile(m: Machine): Promise<Trouble | undefined> {
  const { w, s } = m
  if (s.ended) return undefined
  const asked = s.wanted, asks = s.asks
  let found: Trouble | undefined
  try {
    found = asked ? await open(m) : await remove(m)
  } catch (e) {
    console.error('kage phone:', (e as Error).message)
    found = { problem: WORDS.broke }
  }
  if (s.ended || s.asks !== asks) return found
  s.ok = asked && !found
  s.fault = found
  s.checkedAt = w.now()
  if (!s.wanted && !routeMayBeUp(s)) w.door.close()
  schedule(m)
  return found
}

function run(m: Machine): Promise<Trouble | undefined> {
  const next = m.s.turn.then(() => reconcile(m))
  m.s.turn = next
  return next
}

function go(m: Machine): Promise<Trouble | undefined> {
  const { s } = m, next = run(m)
  const checking: Promise<unknown> = next.finally(() => { if (s.checking === checking) s.checking = undefined })
  s.checking = checking
  return next
}

function check(m: Machine): Promise<unknown> {
  const { s } = m
  if (s.ended || (!s.wanted && !routeMayBeUp(s))) return Promise.resolve()
  return s.checking ?? go(m)
}

export const within = <T>(ms: number, work: Promise<T>) => new Promise<{ done: T } | undefined>(done => {
  const timer = setTimeout(() => done(undefined), ms)
  void work.then(value => done({ done: value })).finally(() => clearTimeout(timer))
})

async function on(m: Machine): Promise<Trouble | undefined> {
  const { w, s } = m
  if (!save(m, { wanted: true, note: undefined }) && !s.wanted) return { problem: WORDS.notSavedOn }
  if (!s.wanted) {
    s.asks++
    s.ok = false
    s.fault = undefined
  }
  s.wanted = true
  return (await within(w.onMs, go(m)))?.done
}

async function off(m: Machine): Promise<Trouble | undefined> {
  const { w, s } = m
  s.asks++
  s.wanted = s.ok = false
  s.cancel()
  w.door.drop()
  s.fault = undefined
  if (!save(m, { note: undefined }) && s.kept.wanted) s.unsaved = WORDS.notSavedOff
  if (!routeMayBeUp(s)) w.door.close()
  const answered = await within(ANSWER_MS, go(m))
  return s.unsaved ? { problem: s.unsaved } : answered?.done
}

function stop(m: Machine) {
  const { w, s } = m
  if (s.ended) return
  s.ended = true
  s.cancel()
  w.route.abort()
  const port = portOf(m)
  if (routeMayBeUp(s) && port !== undefined) {
    const got = w.route.closeNow(owner => mayClose(m, owner), s.kept.name ?? '', port)
    if (got.owner && !got.leads && !s.opening) forget(m, got.owner)
    save(m, { note: got.leads ? WORDS.notRemovedAtStop : undefined })
  } else if (s.unsaved) {
    save(m, {})
  }
  w.door.close()
}

function pending(s: State) {
  if (s.ended) return undefined
  if (s.wanted) return s.ok ? undefined : WORDS.turningOn
  return routeMayBeUp(s) ? WORDS.stillRemoving : undefined
}

function words({ s }: Machine, newestPhone: number): { problem?: string; link?: string } {
  const { movedAt, name, note } = s.kept
  const moved = s.wanted && movedAt !== undefined && name !== undefined && newestPhone <= movedAt ? WORDS.moved(name) : undefined
  const problem = s.unsaved ?? s.fault?.problem ?? pending(s) ?? moved ?? note
  return { ...problem !== undefined && { problem }, ...s.fault?.link !== undefined && { link: s.fault.link } }
}

export function phoneSwitch(w: World) {
  const m: Machine = { w, s: firstState(w.setup.read()) }, { s } = m
  return {
    on: () => on(m),
    off: () => off(m),
    check: () => check(m),
    stop: () => stop(m),
    start: () => check(m),
    hold: () => hold(m),
    gate: () => !s.wanted ? 'phones-off' as const : !s.ok || !w.door.held() ? 'phones-stuck' as const : undefined,
    wanted: () => s.wanted,
    needsDoor: () => s.wanted || routeMayBeUp(s),
    settled: () => s.wanted && !s.ok ? s.turn : Promise.resolve(),
    words: (newestPhone: number) => words(m, newestPhone),
    async lookAgain() { if (w.now() - s.checkedAt >= LOOK_AGAIN_MS) await within(ANSWER_MS, check(m)) },
  }
}
