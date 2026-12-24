import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { WORDS } from '../phone-switch.ts'
import { fakeWorld, NAMES, type Fails } from './phone-world-setup.ts'

type World = ReturnType<typeof fakeWorld>
type Step = 'on' | 'off' | 'check' | 'start' | 'stop' | 'rename' | 'forward' | 'unforward' | 'wipe' | 'release' | 'heal' | `fail ${keyof Fails}`
type Expected = { wanted: boolean; port: 'held' | 'free'; route: 'up' | 'none'; phone: 'answered' | 'phones-off' | 'phones-stuck' | 'nothing'; words?: string | RegExp }

async function play(w: World, step: Step) {
  const life = w.life()
  if (step === 'on' || step === 'off') void life[step]()
  else if (step === 'check') await w.fire()
  else if (step === 'start') await w.start()
  else if (step === 'stop') await w.stop()
  else if (step === 'rename') w.truth.name = NAMES[1]!
  else if (step === 'forward') w.truth.forward = true
  else if (step === 'unforward') w.truth.forward = false
  else if (step === 'wipe') w.truth.web = false
  else if (step === 'release') w.release()
  else if (step === 'heal') w.heal()
  else w.fails[step.slice(5) as keyof Fails] = true
  await w.quiet()
}

function seen(w: World): Omit<Expected, 'words'> & { words?: string } {
  const life = w.life(), { held, web, forward } = w.truth
  const words = life.words(0).problem
  return {
    wanted: life.wanted(), port: held ? 'held' : 'free', route: web || forward ? 'up' : 'none',
    phone: held ? life.gate() ?? 'answered' : 'nothing',
    ...words !== undefined && { words },
  }
}

const OFF = { wanted: false, port: 'free', route: 'none', phone: 'nothing' } as const
const OPEN = { wanted: true, port: 'held', route: 'up', phone: 'answered' } as const
const STUCK = { wanted: true, port: 'held', phone: 'phones-stuck' } as const
const SHUT = { wanted: false, port: 'held', route: 'up', phone: 'phones-off' } as const

const TABLE: [string, Step[], Expected][] = [
  ['never turned on', ['start'], OFF],
  ['on', ['start', 'on'], OPEN],
  ['on, then off', ['start', 'on', 'off'], OFF],
  ['on, computer status fails', ['start', 'fail status', 'on'], { ...STUCK, route: 'none', words: /Tailscale is not running/ }],
  ['on, port taken', ['start', 'fail listen', 'on'], { wanted: true, port: 'free', route: 'none', phone: 'nothing', words: WORDS.portBusy }],
  ['on, serve fails and applied nothing', ['start', 'fail serve', 'on'], { ...STUCK, route: 'none', words: 'serve failed' }],
  ['on, serve fails but applied', ['start', 'fail serve', 'fail applied', 'on'], { ...STUCK, route: 'up', words: 'serve failed' }],
  ['on, save fails', ['start', 'fail save', 'on'], OFF],
  ['on again while on, save fails', ['start', 'on', 'fail save', 'on'], OPEN],
  ['off while off, save fails', ['start', 'fail save', 'off'], OFF],
  ['off while serve hangs, serve returns, removal is slow', ['start', 'fail hang', 'on', 'fail slowRemoval', 'off', 'release'], { ...SHUT, words: WORDS.stillRemoving }],
  ['on, serve hangs', ['start', 'fail hang', 'on'], { ...STUCK, route: 'none', words: WORDS.turningOn }],
  ['off while serve hangs', ['start', 'fail hang', 'on', 'off', 'release'], OFF],
  ['off while serve hangs, then serve fails, removal is slow', ['start', 'fail hang', 'fail serve', 'on', 'fail slowRemoval', 'off', 'release'], { ...SHUT, route: 'none', words: WORDS.stillRemoving }],
  ['off, removal fails', ['start', 'on', 'fail removal', 'off'], { ...SHUT, words: 'could not remove' }],
  ['off, computer status fails', ['start', 'on', 'fail status', 'off'], { ...SHUT, words: 'could not remove' }],
  ['off, removal fails, later works', ['start', 'on', 'fail removal', 'off', 'heal', 'check'], OFF],
  ['off, save fails', ['start', 'on', 'fail save', 'off'], { ...OFF, words: WORDS.notSavedOff }],
  ['off, save fails, removal fails', ['start', 'on', 'fail save', 'fail removal', 'off'], { ...SHUT, words: WORDS.notSavedOff }],
  ['off, save and removal fail, later work', ['start', 'on', 'fail save', 'fail removal', 'off', 'heal', 'check'], OFF],
  ['off fails, then on fails', ['start', 'on', 'fail removal', 'off', 'fail status', 'on'], { ...STUCK, route: 'up', words: /Tailscale is not running/ }],
  ['check, all well', ['start', 'on', 'check'], OPEN],
  ['check, computer status fails', ['start', 'on', 'fail status', 'check'], { ...STUCK, route: 'up', words: /Tailscale is not running/ }],
  ['check, status comes back', ['start', 'on', 'fail status', 'check', 'heal', 'check'], OPEN],
  ['check, route wiped', ['start', 'on', 'wipe', 'check'], OPEN],
  ['check, route wiped and serve fails', ['start', 'on', 'wipe', 'fail serve', 'check'], { ...STUCK, route: 'none', words: 'serve failed' }],
  ['check, forward appears', ['start', 'on', 'forward', 'check'], { ...STUCK, route: 'up', words: 'a TCP forward' }],
  ['check, forward appears and removal fails', ['start', 'on', 'forward', 'fail removal', 'check'], { ...STUCK, route: 'up', words: 'a TCP forward' }],
  ['check, forward goes', ['start', 'on', 'forward', 'check', 'unforward', 'check'], OPEN],
  ['off with a forward', ['start', 'on', 'forward', 'off'], { ...SHUT, words: 'still there' }],
  ['check, renamed', ['start', 'on', 'rename', 'check'], { ...OPEN, words: WORDS.moved(NAMES[1]!) }],
  ['renamed while off', ['start', 'on', 'off', 'rename', 'on'], { ...OPEN, words: WORDS.moved(NAMES[1]!) }],
  ['renamed while stopped', ['start', 'on', 'stop', 'rename', 'start'], { ...OPEN, words: WORDS.moved(NAMES[1]!) }],
  ['stop while on', ['start', 'on', 'stop'], { ...OFF, wanted: true }],
  ['stop, then start', ['start', 'on', 'stop', 'start'], OPEN],
  ['stop while serve hangs', ['start', 'fail hang', 'on', 'stop'], { ...OFF, wanted: true }],
  ['stop cannot remove', ['start', 'on', 'fail removal', 'stop'], { wanted: true, port: 'free', route: 'up', phone: 'nothing', words: WORDS.notRemovedAtStop }],
  ['stop cannot remove, next start works', ['start', 'on', 'fail removal', 'stop', 'heal', 'start'], { ...OPEN, words: WORDS.notRemovedAtStop }],
  ['failed off, stop cannot remove, next start repairs', ['start', 'on', 'fail removal', 'off', 'stop', 'heal', 'start'], { ...OFF, words: WORDS.notRemovedAtStop }],
  ['restart with the port taken, port freed, removal fails', ['start', 'on', 'fail removal', 'off', 'stop', 'fail listen', 'start', 'heal', 'fail removal', 'check'], { ...SHUT, words: /could not remove/ }],
  ['start, computer status fails', ['start', 'on', 'stop', 'fail status', 'start'], { ...STUCK, route: 'none', words: /Tailscale is not running/ }],
  ['start, port taken with a route left', ['start', 'on', 'fail removal', 'stop', 'heal', 'fail listen', 'start'], { wanted: true, port: 'free', route: 'none', phone: 'nothing', words: WORDS.portBusy }],
]

for (const [state, steps, expected] of TABLE) test(state, async (t: TestContext) => {
  t.mock.method(console, 'error', () => {})
  const w = fakeWorld()
  for (const step of steps) await play(w, step)
  assert.deepEqual({ ...seen(w), words: undefined }, { ...expected, words: undefined })
  const { words } = seen(w)
  if (expected.words instanceof RegExp) assert.match(words!, expected.words)
  else assert.equal(words, expected.words)
  w.check()
})

test('On while already on refuses nothing when it cannot save', async t => {
  t.mock.method(console, 'error', () => {})
  const w = fakeWorld()
  for (const step of ['start', 'on', 'fail save'] as const) await play(w, step)
  assert.equal(await w.life().on(), undefined)
})

test('stopping while Tailscale is still opening the route leaves a note to check again', async t => {
  t.mock.method(console, 'error', () => {})
  const w = fakeWorld()
  for (const step of ['start', 'fail hang', 'on', 'off', 'stop'] as const) await play(w, step)
  assert.equal(w.truth.stored.left, true)
  await play(w, 'heal')
  await play(w, 'start')
  assert.equal(w.truth.stored.left, false)
})

test('the warning about a new address goes once a phone is added again', async () => {
  const w = fakeWorld()
  for (const step of ['start', 'on', 'off', 'rename', 'on'] as const) await play(w, step)
  assert.equal(w.life().words(w.truth.now).problem, WORDS.moved(NAMES[1]!))
  assert.equal(w.life().words(w.truth.now + 1).problem, undefined)
})

const SEQUENCES = 400, STEPS = 25, SEED = Number(process.env.PHONE_SEED ?? 20261224)
const EVENTS: Step[] = ['on', 'on', 'off', 'off', 'check', 'check', 'check', 'start', 'stop', 'rename', 'forward', 'unforward', 'wipe', 'release', 'heal', 'heal', 'fail listen', 'fail status', 'fail serve', 'fail applied', 'fail removal', 'fail save', 'fail hang', 'fail slowRemoval']

function numbers(seed: number) {
  let state = seed
  return (below: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return Math.floor(state / 2 ** 32 * below)
  }
}

function rulesHold(w: World, running: boolean, asked: boolean, story: () => string) {
  w.check(story())
  const { truth } = w, life = w.life()
  if (!running) return assert.equal(truth.held, false, `held after stop: ${story()}`)
  const answered = truth.held && life.gate() === undefined
  if (answered) assert.ok(asked && life.wanted() && truth.stored.wanted, `answered without a saved yes: ${story()}`)
  if (!asked) assert.ok(!answered, `answered after off: ${story()}`)
  const read = life.words(0).problem, waiting = truth.held && life.wanted() && !answered
  if (waiting || (life.wanted() && !truth.held) || (!life.wanted() && truth.web)) assert.ok(read !== undefined, `no reason given: ${story()}`)
  if (answered) assert.ok(read === undefined || read === WORDS.notRemovedAtStop || read === WORDS.moved(truth.name) || read === WORDS.moved(truth.stored.name!), `answered while reading "${read}": ${story()}`)
  if (read === WORDS.notSavedOff) assert.ok(!life.wanted() && !answered, `told off while on: ${story()}`)
  return answered
}

async function settles(w: World, asked: boolean, story: () => string) {
  w.heal()
  w.truth.forward = false
  for (let round = 0; round < 4; round++) await w.fire()
  const { held, web } = w.truth
  if (asked) assert.deepEqual([held, web, w.life().gate()], [true, true, undefined], `did not open: ${story()}`)
  else assert.deepEqual([held, web], [false, false], `did not close: ${story()}`)
  w.check(story())
}

test(`${SEQUENCES} random runs of ${STEPS} steps keep the rules, seed ${SEED}`, async t => {
  t.mock.method(console, 'error', () => {})
  const next = numbers(SEED), reached = { answered: 0, heldWhileOff: 0, stuck: 0, leftAtStop: 0 }
  for (let run = 0; run < SEQUENCES; run++) {
    const w = fakeWorld(), played: Step[] = []
    const story = () => `seed ${SEED}, run ${run}: ${played.join(', ')}`
    await play(w, 'start')
    let running = true, asked = false
    for (let count = 0; count < STEPS; count++) {
      const step = EVENTS[next(EVENTS.length)]!
      if (!running && step !== 'start' && !step.startsWith('fail') && step !== 'heal') continue
      if (running && step === 'start') continue
      played.push(step)
      const couldSave = !w.fails.save
      await play(w, step)
      if (step === 'on' && couldSave) asked = true
      if (step === 'off') asked = false
      if (step === 'stop') running = false
      if (step === 'start') { running = true; asked = w.truth.stored.wanted }
      if (rulesHold(w, running, asked, story)) reached.answered++
      if (running && !asked && w.truth.held) reached.heldWhileOff++
      if (running && w.life().gate() === 'phones-stuck') reached.stuck++
      if (step === 'stop' && w.truth.web) reached.leftAtStop++
    }
    if (!running) { await play(w, 'start'); asked = w.truth.stored.wanted }
    await settles(w, asked, story)
  }
  t.diagnostic(JSON.stringify(reached))
  for (const [state, times] of Object.entries(reached)) assert.ok(times > 5, `the runs reached "${state}" only ${times} times`)
})
