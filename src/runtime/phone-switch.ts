import { PHONE_HTTPS_PORT, type phoneComputer, whyNot } from '../core/phone-knock.ts'

export type Reach = 'none' | 'up' | 'unknown'
export type Trouble = { problem: string; link?: string }
export type Reached = { route: Reach; trouble?: Trouble; unsafe?: boolean }
export type Setup = { wanted: boolean; left?: boolean; name?: string; movedAt?: number; note?: string }
export type Computer = ReturnType<typeof phoneComputer>

export type World = {
  door: { listen(): Promise<boolean>; close(): void; drop(): void; held(): boolean; port(): number }
  setup: { read(): Setup; write(setup: Setup): void }
  computer(): Promise<Computer>
  route: {
    present(): Promise<boolean>
    open(name: string, port: number, stillWanted: () => boolean): Promise<Reached>
    close(name: string, port: number): Promise<Reached>
    closeNow(name: string, port: number): Reached
    abort(): void
  }
  now(): number
  later(ms: number, work: () => void): () => void
  retryMs: number
  watchMs: number
}

const LOOK_AGAIN_MS = 2000
const ANSWER_MS = 1000

export const WORDS = {
  noTailscale: 'Tailscale is not on this computer.',
  portBusy: 'Another program on this computer uses the port Kage needs for phones.',
  notSavedOn: 'Kage could not save that, so phones stay off.',
  notSavedOpen: 'Kage could not save how phones are set up, so no phone gets in.',
  notSavedOff: 'Phones are off now, but Kage could not save that, so they turn on again when Kage next starts.',
  turningOn: 'Kage is still turning phones on.',
  stillRemoving: 'Phones are off. Kage is still removing its address from Tailscale.',
  notRemovedAtStop: 'Kage could not remove its address from Tailscale when it last stopped.',
  broke: 'Kage hit an error while setting up phones. Turn them off and on again.',
  moved: (name: string) => `This computer's name in Tailscale changed, so your phones need the new address, https://${name}:${PHONE_HTTPS_PORT}. Add each phone again there.`,
} as const

export function why(computer: Computer) {
  if ('reason' in computer) return whyNot(computer.reason)
  return computer.userspace ? whyNot('userspace') : undefined
}

type State = {
  kept: Setup; wanted: boolean; route: Reach; ok: boolean; ended: boolean; opening: boolean
  fault?: Trouble; unsaved?: string; checking?: Promise<unknown>; turn: Promise<unknown>; checkedAt: number; cancel: () => void
}
type Machine = { w: World; s: State }

function firstState(kept: Setup): State {
  const route = kept.wanted || kept.left ? 'unknown' : 'none'
  return { kept, wanted: kept.wanted, route, ok: false, ended: false, opening: false, turn: Promise.resolve(), checkedAt: -Infinity, cancel: () => {} }
}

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

async function removeRoute({ w, s }: Machine, computer: Computer): Promise<Trouble | undefined> {
  const name = 'reason' in computer ? s.kept.name ?? '' : computer.name
  const got = await w.route.close(name, w.door.port())
  if (!s.ended) s.route = got.route
  return got.trouble
}

function opened(m: Machine, name: string): Trouble | undefined {
  const { w, s } = m
  if (!s.wanted) return undefined
  const before = s.kept.name
  if (name !== before && !save(m, { name, ...before !== undefined && { movedAt: w.now() } })) return { problem: WORDS.notSavedOpen }
  s.ok = true
  return undefined
}

async function open(m: Machine): Promise<Trouble | undefined> {
  const { w, s } = m, stillWanted = () => s.wanted && !s.ended
  if (!await w.route.present()) return { problem: WORDS.noTailscale }
  const computer = await w.computer()
  if (!stillWanted()) return undefined
  if (!await w.door.listen()) {
    await removeRoute(m, computer)
    return { problem: WORDS.portBusy }
  }
  if (!stillWanted()) return undefined
  const no = why(computer)
  if ('reason' in computer || no !== undefined) {
    if (!('reason' in computer)) await removeRoute(m, computer)
    return { problem: no! }
  }
  if (s.route === 'none') s.route = 'unknown'
  s.opening = true
  const got = await w.route.open(computer.name, w.door.port(), stillWanted).finally(() => s.opening = false)
  if (s.ended) return undefined
  s.route = got.route
  if (got.unsafe) await removeRoute(m, computer)
  return got.trouble ?? opened(m, computer.name)
}

async function remove(m: Machine): Promise<Trouble | undefined> {
  const { w, s } = m
  if (s.route !== 'none' && !w.door.held()) await w.door.listen()
  const trouble = s.route !== 'none' || w.door.held() ? await removeRoute(m, await w.computer()) : undefined
  if (s.route === 'none' && !s.ended && (s.kept.left || s.unsaved)) save(m, { left: false })
  return trouble
}

function schedule(m: Machine) {
  const { w, s } = m
  s.cancel()
  if (s.ended || (!s.wanted && s.route === 'none')) return
  s.cancel = w.later(s.fault ? Math.min(w.retryMs, w.watchMs) : w.watchMs, () => void check(m))
}

async function reconcile(m: Machine): Promise<Trouble | undefined> {
  const { w, s } = m
  if (s.ended) return undefined
  const asked = s.wanted
  let found: Trouble | undefined
  try {
    found = asked ? await open(m) : await remove(m)
  } catch (e) {
    console.error('kage phone:', (e as Error).message)
    found = { problem: WORDS.broke }
  }
  if (s.ended || s.wanted !== asked) return found
  if (found) s.ok = false
  s.fault = found
  s.checkedAt = w.now()
  if (!s.wanted && s.route === 'none') w.door.close()
  schedule(m)
  return found
}

function run(m: Machine): Promise<Trouble | undefined> {
  const next = m.s.turn.then(() => reconcile(m))
  m.s.turn = next
  return next
}

function check(m: Machine): Promise<unknown> {
  const { s } = m
  if (s.ended || (!s.wanted && s.route === 'none')) return Promise.resolve()
  return s.checking ??= run(m).finally(() => s.checking = undefined)
}

const within = <T>(ms: number, work: Promise<T>) => new Promise<{ done: T } | undefined>(done => {
  const timer = setTimeout(() => done(undefined), ms)
  void work.then(value => done({ done: value })).finally(() => clearTimeout(timer))
})

async function on(m: Machine): Promise<Trouble | undefined> {
  const { s } = m
  if (!save(m, { wanted: true, note: undefined }) && !s.wanted) return { problem: WORDS.notSavedOn }
  if (!s.wanted) {
    s.ok = false
    s.fault = undefined
  }
  s.wanted = true
  s.checking = undefined
  return run(m)
}

async function off(m: Machine): Promise<Trouble | undefined> {
  const { w, s } = m
  s.wanted = s.ok = false
  s.checking = undefined
  s.cancel()
  w.door.drop()
  s.fault = undefined
  if (!save(m, { left: s.route !== 'none', note: undefined }) && s.kept.wanted) s.unsaved = WORDS.notSavedOff
  const answered = await within(ANSWER_MS, run(m))
  return s.unsaved ? { problem: s.unsaved } : answered?.done
}

function stop(m: Machine) {
  const { w, s } = m
  if (s.ended) return
  s.ended = true
  s.cancel()
  w.route.abort()
  if (s.route !== 'none' || w.door.held()) {
    s.route = w.route.closeNow(s.kept.name ?? '', w.door.port()).route
    const stuck = s.route !== 'none'
    save(m, { left: stuck || s.opening, note: stuck ? WORDS.notRemovedAtStop : undefined })
  } else if (s.unsaved) {
    save(m, { left: false })
  }
  w.door.close()
}

function pending(s: State) {
  if (s.ended) return undefined
  if (s.wanted) return s.ok ? undefined : WORDS.turningOn
  return s.route === 'none' ? undefined : WORDS.stillRemoving
}

function words({ s }: Machine, newestPhone: number): { problem?: string; link?: string } {
  const { movedAt, name, note } = s.kept
  const moved = movedAt !== undefined && name !== undefined && newestPhone <= movedAt ? WORDS.moved(name) : undefined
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
    gate: () => !s.wanted ? 'phones-off' as const : !s.ok || !w.door.held() ? 'phones-stuck' as const : undefined,
    wanted: () => s.wanted,
    route: () => s.route,
    needsDoor: () => s.wanted || s.route !== 'none',
    settled: () => s.wanted && !s.ok ? s.turn : Promise.resolve(),
    words: (newestPhone: number) => words(m, newestPhone),
    async lookAgain() { if (w.now() - s.checkedAt >= LOOK_AGAIN_MS) await within(ANSWER_MS, check(m)) },
  }
}
