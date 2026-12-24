import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { phoneSwitch } from '../phone-switch.ts'
import { play, type Step } from './phone-play-setup.ts'
import { fakeFacts, fakeSwitchWorld, fakeWorld, tick } from './phone-world-setup.ts'

const quiet = (t: TestContext) => t.mock.method(console, 'error', () => {})
const recorded = (stored: { mayBeUp?: { login: string }[] }) => (stored.mayBeUp ?? []).map(owner => owner.login)

async function played(t: TestContext, steps: Step[]) {
  quiet(t)
  const w = fakeWorld()
  for (const step of steps) await play(w, step)
  return w
}

test('Off on a full disk is saved when the disk frees, so a crash leaves phones off', async t => {
  const w = await played(t, ['start', 'on', 'fail save', 'off', 'heal'])
  await w.fire()
  assert.deepEqual([w.truth.stored.wanted, w.life().words([]).problem], [false, undefined])
  w.truth.held = undefined
  await w.start()
  await w.quiet()
  assert.equal(w.life().wanted(), false)
})

test('after a tailnet rename, Off removes the route and lets go of the port', async t => {
  const w = await played(t, ['start', 'on'])
  w.truth.names.a = 'box.fancy-name.ts.net'
  for (const step of ['check', 'off', 'check'] as const) await play(w, step)
  assert.deepEqual([w.truth.held, w.truth.serve.a.to], [undefined, undefined])
})

async function driven(t: TestContext) {
  quiet(t)
  const facts = fakeFacts()
  const world = fakeSwitchWorld(facts, () => () => {})
  const settle = async () => { for (let turn = 0; turn < 60; turn++) await tick() }
  return { facts, world, settle }
}

test('an account switch during an open that serves nothing records no route', async t => {
  const { facts, world, settle } = await driven(t)
  const open = world.route.open
  let switching = false
  world.route.open = (...asked) => {
    if (switching) Object.assign(facts.truth, { account: 'b' }).serve.b = { to: 9999 }
    return open(...asked)
  }
  const life = phoneSwitch(world)
  void life.on()
  await settle()
  switching = true
  void life.check()
  await settle()
  assert.deepEqual(recorded(facts.truth.stored), ['a@example.com'])
})

for (const quit of ['off', 'stop'] as const) test(`${quit} just before the route is made: nothing is served or recorded`, async t => {
  const { facts, world, settle } = await driven(t)
  const open = world.route.open
  let life: ReturnType<typeof phoneSwitch> | undefined
  world.route.open = (...asked) => {
    void life?.[quit]()
    return open(...asked)
  }
  life = phoneSwitch(world)
  void life.on()
  await settle()
  assert.deepEqual([facts.truth.serve.a.to, recorded(facts.truth.stored)], [undefined, []])
})

async function served(t: TestContext, steps: Step[]) {
  const w = await played(t, steps)
  return { w, b: () => w.truth.serve.b.to }
}

test('a record held only in memory does not let a route be served', async t => {
  const { w, b } = await served(t, ['start', 'fail hang', 'on', 'switch', 'fail save', 'release'])
  for (const step of ['wipe', 'check'] as const) await play(w, step)
  assert.deepEqual([b(), recorded(w.truth.stored)], [undefined, ['a@example.com']])
})

test('a save that failed at Off is tried again within seconds', async t => {
  const w = await played(t, ['start', 'on', 'fail save', 'off'])
  assert.equal(w.delay(), 3000)
})

test('quitting saves an Off that could not be saved before', async t => {
  const w = await played(t, ['start', 'on', 'fail save', 'off', 'heal', 'stop'])
  assert.equal(w.truth.stored.wanted, false)
})

test('On clears the sentence left from the last run', async t => {
  const w = await played(t, ['start', 'on', 'fail removal', 'stop', 'heal', 'start', 'on'])
  assert.equal(w.life().words([]).problem, undefined)
})
