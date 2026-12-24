import { test } from 'node:test'
import assert from 'node:assert/strict'
import { phoneSwitch, type Setup, type World } from '../phone-switch.ts'
import { WORDS } from '../phone-words.ts'
import { fakeFacts, fakeSwitchWorld, PORT, SPARE, tick } from './phone-world-setup.ts'

type Computer = ReturnType<typeof fakeFacts>

function kage(computer: Computer, taken: Set<number>) {
  let stored: Setup = { wanted: false }, port: number | undefined
  const free = () => {
    if (port !== undefined) taken.delete(port)
    port = undefined
  }
  const world: World = {
    ...fakeSwitchWorld(computer, () => () => {}),
    setup: { read: () => structuredClone(stored), write: setup => { stored = structuredClone(setup) } },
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
  return { start: () => phoneSwitch(world), crash: free }
}

const quiet = async () => { for (let turn = 0; turn < 40; turn++) await tick() }

test('a Kage that crashed, lost its route by hand and lost its port to a second Kage takes the phone address back from the second one', async t => {
  const computer = fakeFacts(), taken = new Set<number>()
  const route = () => computer.truth.serve.a.to
  const first = kage(computer, taken), second = kage(computer, taken)
  const say = (step: string) => t.diagnostic(`${step}: route 8444 -> ${route() ?? 'none'}`)

  await second.start().on()
  await quiet()
  say('B turns phones on')
  second.crash()
  computer.truth.serve.a = {}
  say('B crashes, the owner removes its route')
  const a = first.start()
  await a.on()
  await quiet()
  say('A turns phones on')
  assert.equal(route(), PORT)

  const b = second.start()
  const told = (who: typeof b) => who.words([]).problem
  await b.check()
  say(`B starts again and says "${told(b)}"`)
  assert.equal(route(), undefined)
  assert.equal(told(b), WORDS.portBusy)
  await b.check()
  say('B tries again after 3 seconds, on another local port')
  assert.equal(route(), SPARE)
  assert.equal(told(b), undefined)
  await a.check()
  say(`A checks after a minute and says "${told(a)}"`)
  assert.equal(route(), SPARE)
  assert.equal(told(a), 'held by another')
  assert.equal(a.gate(), 'phones-stuck')
})
