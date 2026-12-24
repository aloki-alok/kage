import { test } from 'node:test'
import assert from 'node:assert/strict'
import { phonePorts } from '../phone.ts'
import { phoneSwitch, type Setup, type World } from '../phone-switch.ts'
import { fakeFacts, fakeSwitchWorld, numbers, tick } from './phone-world-setup.ts'

type Computer = ReturnType<typeof fakeFacts>

function kage(computer: Computer, taken: Set<number>, next: (below: number) => number) {
  let stored: Setup = { wanted: false }, port: number | undefined, full = false, timer: (() => void) | undefined
  const free = () => {
    if (port !== undefined) taken.delete(port)
    port = undefined
  }
  const served = async () => computer.truth.account === 'out' ? [] : [computer.truth.serve[computer.truth.account].to ?? 0]
  const world: World = {
    ...fakeSwitchWorld(computer, work => {
      timer = work
      return () => {}
    }),
    ports: phonePorts({ pick: () => 20_000 + next(10_000) }, served),
    setup: {
      read: () => structuredClone(stored),
      write(setup) {
        if (full) throw new Error('disk full')
        stored = structuredClone(setup)
      },
    },
    door: {
      async listen(wanted) {
        if (port !== undefined) return true
        if (taken.has(wanted)) return false
        taken.add(port = wanted)
        return true
      },
      close: free, drop: () => {}, held: () => port !== undefined, port: () => port,
    },
  }
  let life: ReturnType<typeof phoneSwitch> | undefined
  return {
    port: () => port,
    run(step: Step) {
      if (step === 'fill') full = true
      else if (step === 'free') full = false
      else if (step === 'start' && !life) {
        life = phoneSwitch(world)
        void life.start()
      } else if (!life) return
      else if (step === 'on' || step === 'off') void life[step]()
      else if (step === 'check') timer?.()
      else if (step === 'quit' || step === 'crash') {
        if (step === 'quit') life.stop()
        free()
        life = timer = undefined
      }
    },
  }
}

const KAGE_STEPS = ['start', 'start', 'on', 'on', 'off', 'check', 'check', 'quit', 'crash', 'fill', 'free'] as const
const COMPUTER_STEPS = ['sign out', 'sign in', 'sign in', 'wipe'] as const
type Step = typeof KAGE_STEPS[number]

function change({ truth }: Computer, step: typeof COMPUTER_STEPS[number]) {
  if (step === 'sign in') truth.account = 'a'
  else {
    truth.serve.a = {}
    if (step === 'sign out') truth.account = 'out'
  }
}

const SEQUENCES = 300, STEPS = 40, SEED = Number(process.env.PHONE_SEED ?? 20261224)

test(`${SEQUENCES} random runs of two Kages never cost one of them its route, seed ${SEED}`, async t => {
  t.mock.method(console, 'error', () => {})
  const reached = { served: 0, both: 0 }
  for (let run = 0; run < SEQUENCES; run++) {
    const computer = fakeFacts(), taken = new Set<number>(), next = numbers(SEED + run), played: string[] = []
    const kages = [kage(computer, taken, next), kage(computer, taken, next)]
    for (let count = 0; count < STEPS; count++) {
      const route = computer.truth.serve.a.to, owner = kages.findIndex(one => route !== undefined && one.port() === route)
      const actor = next(5) === 0 ? -1 : next(2)
      if (actor < 0) {
        const step = COMPUTER_STEPS[next(COMPUTER_STEPS.length)]!
        played.push(step)
        change(computer, step)
      } else {
        const step = KAGE_STEPS[next(KAGE_STEPS.length)]!
        played.push(`${'AB'[actor]} ${step}`)
        kages[actor]!.run(step)
      }
      for (let turn = 0; turn < 40; turn++) await tick()
      if (owner >= 0 && actor >= 0 && actor !== owner) assert.equal(computer.truth.serve.a.to, route, `seed ${SEED}, run ${run}: ${played.join(', ')}`)
      if (owner >= 0) reached.served++
      if (kages.every(one => one.port() !== undefined)) reached.both++
    }
  }
  t.diagnostic(JSON.stringify(reached))
  for (const [state, times] of Object.entries(reached)) assert.ok(times > 50, `the runs reached "${state}" only ${times} times`)
})
