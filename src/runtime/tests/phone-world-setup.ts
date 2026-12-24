import assert from 'node:assert/strict'
import { type Owner, phoneComputer } from '../../core/phone-knock.ts'
import { phoneSwitch, type Reached, type Setup, type World } from '../phone-switch.ts'

export const PORT = 8799, SPARE = 8850, ELSEWHERE = 9999

export type Account = 'a' | 'b'
export type Fails = { listen: boolean; status: boolean; serve: boolean; applied: boolean; removal: boolean; save: boolean; hang: boolean; slowRemoval: boolean; slowStatus: boolean; missing: boolean }
const NOTHING: Fails = { listen: false, status: false, serve: false, applied: false, removal: false, save: false, hang: false, slowRemoval: false, slowStatus: false, missing: false }

type Served = { to?: number; mine?: boolean; name?: string }

export function numbers(seed: number) {
  let state = seed
  return (below: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return Math.floor(state / 2 ** 32 * below)
  }
}

export const tick = () => new Promise<void>(done => setImmediate(done))

export function fakeFacts(seed?: number) {
  const truth = {
    account: 'a' as Account | 'out', names: { a: 'box.tail1.ts.net', b: 'box.tail2.ts.net' }, serve: { a: {} as Served, b: {} as Served },
    forward: false, held: undefined as number | undefined, stored: { wanted: false } as Setup, now: 1_000_000, stopping: false, asked: 0, servedUnseen: false,
  }
  const fails: Fails = { ...NOTHING }
  const waiting: (() => void)[] = []
  const next = seed === undefined ? () => 0 : numbers(seed)
  const mine = (account: Account) => !!truth.serve[account].mine && truth.serve[account].to !== undefined
  return {
    truth, fails, mine,
    broken: [] as string[],
    held: () => new Promise<void>(done => { waiting.push(done) }),
    release: () => waiting.splice(0).forEach(done => done()),
    async slowly() { for (let n = next(4); n > 0; n--) await tick() },
  }
}

type Facts = ReturnType<typeof fakeFacts>

function fakeDoor({ truth, fails, broken, mine }: Facts): World['door'] {
  return {
    async listen(port) {
      if (truth.held !== undefined) return true
      if (fails.listen) return false
      truth.held = port
      return true
    },
    close() {
      for (const account of ['a', 'b'] as const) if (!truth.stopping && mine(account) && truth.serve[account].to === truth.held) broken.push(`let go of the port while the route of account ${account} was up`)
      truth.held = undefined
    },
    drop: () => {},
    held: () => truth.held !== undefined,
    port: () => truth.held,
  }
}

const USER_IDS = { a: 7, b: 8 }
const ownerAt = (truth: Facts['truth'], account: Account): Owner => ({ id: USER_IDS[account], login: `${account}@example.com`, name: truth.names[account] })

function computerAt(facts: Facts) {
  const { truth, fails } = facts
  if (fails.status) return phoneComputer(undefined)
  if (truth.account === 'out') return phoneComputer({ BackendState: 'NeedsLogin' })
  const owner = ownerAt(truth, truth.account)
  return phoneComputer({ BackendState: 'Running', TUN: true, Self: { DNSName: `${owner.name}.`, UserID: owner.id, TailscaleIPs: ['100.64.0.1'] }, User: { [owner.id]: { LoginName: owner.login } } })
}

const current = ({ truth }: Facts): Served => truth.account === 'out' ? {} : truth.serve[truth.account]
const forwarded = ({ truth }: Facts, port: number) => truth.forward && port === PORT

const failedRemoval: Reached = { leads: true, trouble: { problem: 'could not remove' } }

function removal(facts: Facts, name: string, port: number): Reached {
  const served = current(facts), { truth } = facts
  if (facts.fails.removal || facts.fails.status) return failedRemoval
  if (truth.account === 'out' || name !== truth.names[truth.account]) truth.servedUnseen = true
  if (served.to === port && truth.account !== 'out') {
    const actual = truth.names[truth.account]
    if (served.name !== name) served.name = actual
    if (served.name !== actual) return failedRemoval
    Object.assign(served, { to: undefined, mine: false, name: undefined })
  }
  return forwarded(facts, port) ? { leads: true, trouble: { problem: 'still there' } } : { leads: false }
}

function opener(facts: Facts, aborts: () => number): World['route']['open'] {
  const { truth, fails } = facts
  return async (name, port, record, replacing) => {
    await facts.slowly()
    const served = current(facts)
    const apply = () => {
      const landed = current(facts)
      truth.servedUnseen = landed !== truth.serve[name.includes('.tail2.') ? 'b' : 'a']
      Object.assign(landed, { to: port, mine: true, name })
    }
    if (forwarded(facts, port)) return { leads: true, unsafe: true, trouble: { problem: 'a TCP forward' } }
    if (served.to !== undefined && served.to !== port && served.to !== replacing) return { leads: false, trouble: { problem: 'held by another', heldPort: served.to } }
    if (!record()) return { leads: served.to === port }
    if (served.to === port && served.name === name) return { leads: true }
    if (truth.account === 'out') return { leads: true, ran: true, trouble: { problem: 'serve failed' } }
    if (fails.hang) {
      if (fails.applied) apply()
      const before = aborts()
      await facts.held()
      if (aborts() !== before) return { leads: true, ran: true }
    }
    if (!fails.serve || fails.applied) apply()
    return fails.serve ? { leads: true, ran: true, trouble: { problem: 'serve failed' } } : { leads: true, ran: true }
  }
}

function fakeRoute(facts: Facts): World['route'] {
  const { truth, fails } = facts
  let aborts = 0
  return {
    present: async () => !fails.missing,
    open: opener(facts, () => aborts),
    async close(name, port) {
      if (fails.slowRemoval) await facts.held()
      await facts.slowly()
      return removal(facts, name, port)
    },
    closeNow(may, _stored, port) {
      truth.stopping = true
      if (fails.status) return failedRemoval
      const owner = truth.account === 'out' ? undefined : ownerAt(truth, truth.account)
      if (!owner) return { leads: true }
      if (!may(owner)) return { leads: false }
      return { ...removal(facts, owner.name, port), owner }
    },
    abort() {
      aborts++
      facts.release()
    },
  }
}

function fakePorts({ truth, fails }: Facts): World['ports'] {
  return async (remembered, made) => {
    if (made && remembered !== undefined) return [remembered]
    const taken = [truth.account === 'out' ? undefined : truth.serve[truth.account].to, truth.forward ? PORT : undefined]
    return fails.listen ? [] : [...new Set([remembered ?? PORT, PORT, SPARE])].filter(port => !taken.includes(port))
  }
}

export function fakeSwitchWorld(facts: Facts, timer: (work: () => void, ms: number) => () => void): World {
  const { truth, fails } = facts
  return {
    door: fakeDoor(facts),
    ports: fakePorts(facts),
    setup: {
      read: () => structuredClone(truth.stored),
      write(setup) {
        if (fails.save) throw new Error('cannot save')
        truth.stored = structuredClone(setup)
      },
    },
    async computer() {
      truth.asked++
      if (fails.slowStatus) await facts.held()
      await facts.slowly()
      if (!fails.status) truth.servedUnseen = false
      return computerAt(facts)
    },
    route: fakeRoute(facts),
    now: () => truth.now,
    later: (ms, work) => timer(work, ms),
    retryMs: 3000,
    watchMs: 60_000,
    onMs: 1,
  }
}

export function fakeWorld(seed?: number) {
  const facts = fakeFacts(seed), { truth, fails, broken, release } = facts
  let timer: (() => void) | undefined, delay = 0

  const world = fakeSwitchWorld(facts, (work, ms) => {
    delay = ms
    timer = work
    return () => { if (timer === work) timer = undefined }
  })

  let life = phoneSwitch(world)
  const quiet = async () => { for (let turn = 0; turn < 40; turn++) await tick() }
  const unstick = () => {
    fails.hang = fails.slowRemoval = fails.slowStatus = false
    release()
  }

  return {
    truth, fails, broken, quiet, unstick, release, mine: facts.mine,
    life: () => life,
    delay: () => delay,
    heal: () => {
      unstick()
      Object.assign(fails, NOTHING)
    },
    async fire() {
      truth.now += 60_000
      await tick()
      const due = timer
      timer = undefined
      due?.()
      await quiet()
    },
    async stop() {
      truth.stopping = true
      life.stop()
      truth.held = undefined
      await quiet()
    },
    async start() {
      truth.stopping = false
      life = phoneSwitch(world)
      if (life.needsDoor()) await life.hold()
      void life.start()
    },
    check: (story?: string) => assert.deepEqual(broken, [], story),
  }
}
