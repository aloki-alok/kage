import assert from 'node:assert/strict'
import { phoneComputer } from '../../core/phone-knock.ts'
import { phoneSwitch, type Reached, type Setup, type World } from '../phone-switch.ts'

export const NAMES = ['box.tail1.ts.net', 'desk.tail1.ts.net']

export type Fails = { listen: boolean; status: boolean; serve: boolean; applied: boolean; removal: boolean; save: boolean; hang: boolean; slowRemoval: boolean }
const NOTHING: Fails = { listen: false, status: false, serve: false, applied: false, removal: false, save: false, hang: false, slowRemoval: false }

const status = (name: string) => phoneComputer({ BackendState: 'Running', TUN: true, Self: { DNSName: `${name}.`, UserID: 7, TailscaleIPs: ['100.64.0.1'] }, User: { 7: { LoginName: 'owner@example.com' } } })

function fakeFacts() {
  const truth = { web: false, forward: false, name: NAMES[0]!, held: false, stored: { wanted: false } as Setup, now: 1_000_000, stopping: false }
  const fails: Fails = { ...NOTHING }
  const waiting: (() => void)[] = []
  return {
    truth, fails,
    broken: [] as string[],
    held: () => new Promise<void>(done => { waiting.push(done) }),
    release: () => waiting.splice(0).forEach(done => done()),
    leads: () => truth.web || truth.forward,
  }
}

type Facts = ReturnType<typeof fakeFacts>

function fakeDoor({ truth, fails, broken, leads }: Facts): World['door'] {
  return {
    listen: async () => fails.listen && !truth.held ? false : truth.held = true,
    close() {
      if (truth.held && leads() && !truth.stopping) broken.push('let go of the port while the route was up')
      truth.held = false
    },
    drop: () => {},
    held: () => truth.held,
    port: () => 8799,
  }
}

function fakeRoute(facts: Facts): World['route'] {
  const { truth, fails } = facts
  let aborts = 0
  const failed: Reached = { route: 'unknown', trouble: { problem: 'could not remove' } }
  const removal = (): Reached => {
    if (fails.removal || fails.status) return failed
    truth.web = false
    return facts.leads() ? { route: 'up', trouble: { problem: 'still there' } } : { route: 'none' }
  }
  return {
    present: async () => true,
    async open(_name, _port, stillWanted) {
      if (truth.forward) return { route: 'up', unsafe: true, trouble: { problem: 'a TCP forward' } }
      if (!stillWanted()) return { route: 'unknown' }
      if (fails.hang) {
        if (fails.applied) truth.web = true
        const before = aborts
        await facts.held()
        if (aborts !== before) return { route: 'unknown' }
      }
      if (!fails.serve || fails.applied) truth.web = true
      return fails.serve ? { route: 'unknown', trouble: { problem: 'serve failed' } } : { route: 'up' }
    },
    async close() {
      if (fails.slowRemoval) await facts.held()
      return removal()
    },
    closeNow() {
      truth.stopping = true
      return removal()
    },
    abort() {
      aborts++
      facts.release()
    },
  }
}

export function fakeWorld() {
  const facts = fakeFacts(), { truth, fails, broken, release } = facts
  let timer: (() => void) | undefined

  const world: World = {
    door: fakeDoor(facts),
    setup: {
      read: () => ({ ...truth.stored }),
      write(setup) {
        if (fails.save) throw new Error('cannot save')
        truth.stored = { ...setup }
      },
    },
    computer: async () => fails.status ? phoneComputer(undefined) : status(truth.name),
    route: fakeRoute(facts),
    now: () => truth.now,
    later(_ms, work) {
      timer = work
      return () => { if (timer === work) timer = undefined }
    },
    retryMs: 3000,
    watchMs: 60_000,
  }

  let life = phoneSwitch(world)
  const tick = () => new Promise<void>(done => setImmediate(done))
  const quiet = async () => { for (let turn = 0; turn < 6; turn++) await tick() }

  return {
    truth, fails, broken,
    life: () => life,
    release: () => { fails.hang = false; release() },
    heal: () => { Object.assign(fails, NOTHING); release() },
    async fire() {
      truth.now += 60_000
      const due = timer
      timer = undefined
      due?.()
      await quiet()
    },
    async stop() {
      truth.stopping = true
      life.stop()
      truth.held = false
      await quiet()
    },
    async start() {
      truth.stopping = false
      life = phoneSwitch(world)
      if (life.needsDoor()) await world.door.listen()
      void life.start()
      await quiet()
    },
    quiet,
    check: (story?: string) => assert.deepEqual(broken, [], story),
  }
}
