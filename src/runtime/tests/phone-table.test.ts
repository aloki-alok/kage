import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { WORDS } from '../phone-words.ts'
import { begin, play, type Step, type World } from './phone-play-setup.ts'
import { ELSEWHERE, fakeWorld, numbers, PORT, tick } from './phone-world-setup.ts'

type Expected = { wanted: boolean; port: 'held' | 'free'; route: 'up' | 'none'; phone: 'answered' | 'phones-off' | 'phones-stuck' | 'nothing'; words?: string | RegExp }

const PAIRED = [{ host: 'box.tail1.ts.net' }]

function seen(w: World): Omit<Expected, 'words'> & { words?: string } {
  const life = w.life(), held = w.truth.held !== undefined, web = w.mine('a') || w.mine('b'), forward = w.truth.forward
  const words = life.words(PAIRED).problem
  return {
    wanted: life.wanted(), port: held ? 'held' : 'free', route: web || forward ? 'up' : 'none',
    phone: held ? life.gate() ?? 'answered' : 'nothing',
    ...words !== undefined && { words },
  }
}

const DESK = 'desk.tail1.ts.net', OTHER_NET = 'box.tail2.ts.net'
const OFF = { wanted: false, port: 'free', route: 'none', phone: 'nothing' } as const
const OPEN = { wanted: true, port: 'held', route: 'up', phone: 'answered' } as const
const STUCK = { wanted: true, port: 'held', phone: 'phones-stuck' } as const
const SHUT = { wanted: false, port: 'held', route: 'up', phone: 'phones-off' } as const

const TABLE: [string, Step[], Expected][] = [
  ['never turned on', ['start'], OFF],
  ['on', ['start', 'on'], OPEN],
  ['on, then off', ['start', 'on', 'off'], OFF],
  ['on, computer status fails', ['start', 'fail status', 'on'], { ...STUCK, route: 'none', words: /Tailscale is not running/ }],
  ['on, Tailscale missing', ['start', 'fail missing', 'on'], { wanted: true, port: 'free', route: 'none', phone: 'nothing', words: WORDS.noTailscale }],
  ['on, port 8444 belongs to another Kage', ['start', 'other', 'on'], { ...STUCK, route: 'none', words: 'held by another' }],
  ['off, after another Kage held port 8444', ['start', 'other', 'on', 'off'], OFF],
  ['on, the other Kage turned phones off', ['start', 'other', 'on', 'unother', 'check'], OPEN],
  ['check, another Kage took port 8444', ['start', 'on', 'other', 'check'], { ...STUCK, route: 'none', words: 'held by another' }],
  ['two Ons at once', ['start', 'on', 'on'], OPEN],
  ['off then on while the removal is slow', ['start', 'on', 'fail slowRemoval', 'off', 'on', 'release'], OPEN],
  ['off under another account', ['start', 'on', 'switch', 'off'], { ...SHUT, words: WORDS.signedAway }],
  ['off under no account', ['start', 'on', 'logout', 'off'], { ...SHUT, words: WORDS.signedAway }],
  ['off under another account, then the first is back', ['start', 'on', 'switch', 'off', 'switch', 'check'], OFF],
  ['off under another account, then restart', ['start', 'on', 'switch', 'off', 'stop', 'start'], { ...SHUT, words: WORDS.signedAway }],
  ['restart under another account, then the first is back', ['start', 'on', 'switch', 'off', 'stop', 'start', 'switch', 'check'], OFF],
  ['on under a new account while the old route waits', ['start', 'on', 'switch', 'off', 'on'], { ...OPEN, words: WORDS.moved(OTHER_NET) }],
  ['off again under the new account', ['start', 'on', 'switch', 'off', 'on', 'off'], { ...SHUT, words: WORDS.signedAway }],
  ['both accounts seen again', ['start', 'on', 'switch', 'off', 'on', 'off', 'switch', 'check'], OFF],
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
  ['off, computer status fails', ['start', 'on', 'fail status', 'off'], { ...SHUT, words: WORDS.signedAway }],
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
  ['check, renamed', ['start', 'on', 'rename', 'check'], { ...OPEN, words: WORDS.moved(DESK) }],
  ['renamed while off', ['start', 'on', 'off', 'rename', 'on'], { ...OPEN, words: WORDS.moved(DESK) }],
  ['renamed while stopped', ['start', 'on', 'stop', 'rename', 'start'], { ...OPEN, words: WORDS.moved(DESK) }],
  ['stop while on', ['start', 'on', 'stop'], { ...OFF, wanted: true }],
  ['stop, then start', ['start', 'on', 'stop', 'start'], OPEN],
  ['stop while serve hangs', ['start', 'fail hang', 'on', 'stop'], { ...OFF, wanted: true }],
  ['stop cannot remove', ['start', 'on', 'fail removal', 'stop'], { wanted: true, port: 'free', route: 'up', phone: 'nothing', words: WORDS.notRemovedAtStop }],
  ['stop cannot remove, next start works', ['start', 'on', 'fail removal', 'stop', 'heal', 'start'], { ...OPEN, words: WORDS.notRemovedAtStop }],
  ['failed off, stop cannot remove, next start repairs', ['start', 'on', 'fail removal', 'off', 'stop', 'heal', 'start'], { ...OFF, words: WORDS.notRemovedAtStop }],
  ['restart with the port taken, port freed, removal fails', ['start', 'on', 'fail removal', 'off', 'stop', 'fail listen', 'start', 'heal', 'fail removal', 'check'], { ...SHUT, words: /could not remove/ }],
  ['restart with the port taken and removal failing', ['start', 'on', 'fail removal', 'stop', 'fail listen', 'start'], { wanted: true, port: 'free', route: 'up', phone: 'nothing', words: WORDS.portTaken }],
  ['restart while off, port taken and removal failing', ['start', 'on', 'fail removal', 'off', 'stop', 'fail listen', 'start'], { wanted: false, port: 'free', route: 'up', phone: 'nothing', words: WORDS.portTaken }],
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
  const reply = w.life().on()
  await w.quiet()
  assert.equal(await reply, undefined)
})

test('checks that overlap ask about the computer once', async t => {
  t.mock.method(console, 'error', () => {})
  const w = fakeWorld()
  for (const step of ['start', 'on'] as const) await play(w, step)
  const before = w.truth.asked
  w.fails.slowStatus = true
  for (let n = 0; n < 3; n++) void w.life().check()
  await w.quiet()
  w.unstick()
  await w.quiet()
  assert.equal(w.truth.asked - before, 2)
})

test('a switch of account while the route is being removed keeps the old account recorded', async t => {
  t.mock.method(console, 'error', () => {})
  const w = fakeWorld()
  for (const step of ['start', 'on', 'fail slowRemoval', 'off', 'switch', 'release'] as const) await play(w, step)
  w.unstick()
  await w.quiet()
  assert.deepEqual([w.mine('a'), w.truth.held !== undefined], [true, true])
})

for (const step of ['off', 'stop'] as const) test(`${step} removes a route to the held port from an account Kage never recorded`, async t => {
  t.mock.method(console, 'error', () => {})
  const w = fakeWorld()
  for (const first of ['start', 'on'] as const) await play(w, first)
  Object.assign(w.truth.serve.b, { to: PORT, mine: true, name: w.truth.names.b })
  await play(w, 'switch')
  await play(w, step)
  assert.equal(w.truth.serve.b.to, undefined)
  assert.equal(w.truth.stored.mayBeUp?.[0]?.login, 'a@example.com')
})

test('a serve that lands on another account records that account', async t => {
  t.mock.method(console, 'error', () => {})
  const w = fakeWorld()
  for (const step of ['start', 'fail hang', 'on', 'switch', 'release'] as const) await play(w, step)
  assert.deepEqual(w.truth.stored.mayBeUp?.map(m => m.login), ['a@example.com', 'b@example.com'])
})

test('without the port, a route under an account Kage never recorded is left alone', async t => {
  t.mock.method(console, 'error', () => {})
  const w = fakeWorld()
  for (const step of ['start', 'on', 'fail removal', 'stop', 'heal', 'switch'] as const) await play(w, step)
  Object.assign(w.truth.serve.b, { to: PORT, mine: false, name: w.truth.names.b })
  for (const step of ['fail listen', 'start', 'off', 'stop'] as const) await play(w, step)
  assert.equal(w.truth.serve.b.to, PORT)
})

test('while the old account is away Kage checks once a minute, not every few seconds', async t => {
  t.mock.method(console, 'error', () => {})
  const w = fakeWorld()
  for (const step of ['start', 'on', 'switch', 'off'] as const) await play(w, step)
  assert.equal(w.delay(), 60_000)
})

test('the warning about a new address goes once a phone is added under the present name', async () => {
  const w = fakeWorld()
  for (const step of ['start', 'on', 'off', 'rename', 'on'] as const) await play(w, step)
  assert.equal(w.life().words(PAIRED).problem, WORDS.moved(DESK))
  assert.equal(w.life().words([...PAIRED, { host: DESK }]).problem, undefined)
  assert.equal(w.life().words([]).problem, undefined)
})

test('stopping while Tailscale is still opening the route leaves it recorded', async t => {
  t.mock.method(console, 'error', () => {})
  const w = fakeWorld()
  for (const step of ['start', 'fail hang', 'on', 'off', 'stop'] as const) await play(w, step)
  assert.equal(w.truth.stored.mayBeUp?.length, 1)
  await play(w, 'heal')
  await play(w, 'start')
  assert.equal(w.truth.stored.mayBeUp?.length ?? 0, 0)
})

test('another Kage keeps its route when this one is turned on, off and stopped', async t => {
  t.mock.method(console, 'error', () => {})
  const w = fakeWorld()
  for (const step of ['start', 'other', 'on', 'check', 'off', 'on', 'stop', 'start', 'off'] as const) await play(w, step)
  assert.equal(w.truth.serve.a.to, ELSEWHERE)
  assert.equal(w.truth.stored.port, PORT)
})

const SEQUENCES = 400, STEPS = 25, SEED = Number(process.env.PHONE_SEED ?? 20261224)
const EVENTS: Step[] = [
  'rename tailnet', 'free disk', 'free disk', 'lose setup', 'damage setup',
  'on', 'on', 'on', 'off', 'off', 'off', 'check', 'check', 'check', 'start', 'start', 'stop', 'rename', 'forward', 'unforward', 'wipe', 'release', 'release', 'heal', 'heal', 'switch', 'switch', 'logout', 'other', 'unother',
  'fail listen', 'fail status', 'fail serve', 'fail applied', 'fail removal', 'fail save', 'fail hang', 'fail slowRemoval', 'fail slowStatus', 'fail missing',
]

const WHILE_STOPPED = /^(start|heal|switch|rename.*|free disk|lose setup|damage setup|fail .*)$/

const OFF_WORDS: (string | undefined)[] = [WORDS.portTaken, undefined, WORDS.stillRemoving, WORDS.signedAway, WORDS.notSavedOff, WORDS.notRemovedAtStop, WORDS.damaged, 'could not remove', 'still there']
const calm = (_: World, read: string | undefined) => read === undefined || read === WORDS.notRemovedAtStop || read.startsWith("This computer's name in Tailscale changed")

function rulesHold(w: World, running: boolean, asked: boolean, story: () => string) {
  w.check(`${w.broken[0]} ${story()}`)
  const { truth } = w, life = w.life()
  if (!running) return assert.equal(truth.held, undefined, `held after stop: ${story()}`)
  const held = truth.held !== undefined, answered = held && life.gate() === undefined, read = life.words(PAIRED).problem
  if (answered) assert.ok(asked && life.wanted() && truth.stored.wanted, `answered without a saved yes: ${story()}`)
  if (answered) assert.ok(calm(w, read), `answered while reading "${read}": ${story()}`)
  if (!asked) assert.ok(!answered, `answered after off: ${story()}`)
  if (!life.wanted()) assert.ok(OFF_WORDS.includes(read), `off, but reading "${read}": ${story()}`)
  if (!life.wanted() && held) assert.ok(read !== undefined, `held while off with no reason: ${story()}`)
  if (life.wanted()) assert.ok(!read?.startsWith('Phones are off'), `on, but reading "${read}": ${story()}`)
  if (life.wanted() && !answered) assert.ok(read !== undefined, `no reason given: ${story()}`)
  return answered
}

function wantedWords(w: World): (string | RegExp | undefined)[] | undefined {
  const { truth, fails } = w, port = truth.held
  if (fails.missing) return [WORDS.noTailscale]
  const taken = truth.stored.mayBeUp?.length ? [WORDS.portTaken] : [WORDS.portBusy]
  if (port === undefined) return fails.save ? [WORDS.portTaken, WORDS.portBusy] : taken
  if (fails.status || truth.account === 'out') return [/Tailscale is not running/]
  const served = truth.serve[truth.account]
  if (truth.forward && port === PORT) return ['a TCP forward']
  if (served.to !== undefined && served.to !== port) return ['held by another']
  if (fails.serve && (served.to !== port || served.name !== truth.names[truth.account])) return fails.save ? ['serve failed', WORDS.notSavedOpen] : ['serve failed']
  return undefined
}

function offWords(w: World): (string | undefined)[] {
  const { truth, fails } = w
  if (truth.held === undefined) return fails.listen ? [...OFF_WORDS, WORDS.portTaken] : [undefined, WORDS.notRemovedAtStop, WORDS.notSavedOff, WORDS.damaged]
  if (fails.status || truth.account === 'out') return [WORDS.signedAway, WORDS.notSavedOff]
  const here = w.mine(truth.account)
  if (fails.removal) return ['could not remove', WORDS.notSavedOff, ...here ? [] : [WORDS.signedAway]]
  if (truth.forward && truth.held === PORT) return ['still there', WORDS.notSavedOff, ...here ? [] : [WORDS.signedAway]]
  assert.ok(!here, `the route of this account is still up: ${JSON.stringify(w.truth)} ${JSON.stringify(w.fails)} ${w.life().words(PAIRED).problem}`)
  return [WORDS.signedAway, WORDS.notSavedOff]
}

async function exactWords(w: World, story: () => string) {
  w.unstick()
  await w.quiet()
  await w.fire()
  await w.fire()
  const life = w.life(), read = life.words(PAIRED).problem, at = () => `${read} / ${JSON.stringify(w.truth)} / ${JSON.stringify(w.fails)} / ${story()}`
  if (!life.wanted()) return assert.ok(offWords(w).includes(read), `wrong words while off: ${at()}`)
  const wrong = wantedWords(w)
  if (wrong) return assert.ok(wrong.some(words => words instanceof RegExp ? words.test(read ?? '') : words === read), `wrong words while stuck: ${at()}`)
  if (w.fails.save && read === WORDS.notSavedOpen) return
  const name = w.truth.names[w.truth.account === 'out' ? 'a' : w.truth.account]
  const expected: (string | undefined)[] = PAIRED.some(phone => phone.host === name) ? [undefined, WORDS.notRemovedAtStop] : [WORDS.moved(name)]
  assert.ok(expected.includes(read) && life.gate() === undefined, `should be open: ${at()}`)
}

async function settles(w: World, asked: boolean, story: () => string, lost: boolean) {
  w.heal()
  await w.quiet()
  await w.fire()
  w.truth.forward = false
  w.truth.account = 'a'
  for (const account of ['a', 'b'] as const) if (w.truth.serve[account].to === ELSEWHERE) w.truth.serve[account].to = undefined
  for (let round = 0; round < 4; round++) await w.fire()
  const shown = w.life().words([]).heldPort
  if (asked && shown !== undefined) {
    assert.ok(lost, `held by a route Kage made and still knows: ${story()}`)
    void w.life().on(shown)
    for (let round = 0; round < 3; round++) await w.fire()
  }
  assert.equal(w.truth.stored.wanted, asked, `the disk does not say what was asked: ${story()}`)
  const { held } = w.truth
  if (asked) assert.deepEqual([held !== undefined, w.truth.serve.a.to, w.truth.serve.a.name, w.life().gate()], [true, held, w.truth.names.a, undefined], `did not open: ${story()}`)
  else {
    assert.equal(w.mine('a'), false, `route left: ${story()}`)
    w.truth.account = 'b'
    for (let round = 0; round < 3; round++) await w.fire()
    assert.deepEqual([w.truth.held, w.mine('b')], [undefined, false], `did not let go: ${story()}`)
  }
  w.check(story())
}

test(`${SEQUENCES} random runs of ${STEPS} overlapping steps keep the rules, seed ${SEED}`, async t => {
  t.mock.method(console, 'error', () => {})
  const next = numbers(SEED), reached = { answered: 0, heldWhileOff: 0, stuck: 0, leftAtStop: 0, away: 0, another: 0, exact: 0, lost: 0, replaced: 0 }
  for (let run = 0; run < SEQUENCES; run++) {
    const w = fakeWorld(SEED + run), played: string[] = []
    const story = () => `seed ${SEED}, run ${run}: ${played.join(', ')}`
    await play(w, 'start')
    let running = true, asked = false
    for (let count = 0; count < STEPS; count++) {
      const offered = running && w.life().words([]).heldPort !== undefined && next(2) === 0
      const step = offered ? 'replace' as const : EVENTS[next(EVENTS.length)]!
      if (!running && !WHILE_STOPPED.test(step)) continue
      if (running && (step === 'start' || step === 'lose setup' || step === 'damage setup')) continue
      const couldSave = !w.fails.save, waits = next(3) === 0 ? 40 : next(6)
      played.push(`${step}/${waits}`)
      await begin(w, step)
      for (let n = 0; n < waits; n++) await tick()
      if ((step === 'on' || step === 'replace') && couldSave) asked = true
      if (step === 'off') asked = false
      if (step === 'stop') running = false
      if (step === 'start') { running = true; asked = w.truth.stored.wanted }
      if (step === 'lose setup' || step === 'damage setup') reached.lost++
      if (step === 'replace') reached.replaced++
      if (rulesHold(w, running, asked, story)) reached.answered++
      if (running && !asked && w.truth.held !== undefined) reached.heldWhileOff++
      if (running && w.life().gate() === 'phones-stuck') reached.stuck++
      if (step === 'stop' && (w.mine('a') || w.mine('b'))) reached.leftAtStop++
      if (running && w.life().words(PAIRED).problem === WORDS.signedAway) reached.away++
      if (w.truth.serve.a.to === ELSEWHERE) reached.another++
      if (running && next(8) === 0) {
        played.push('look')
        await exactWords(w, story)
        reached.exact++
      }
    }
    if (!running) { await play(w, 'start'); asked = w.truth.stored.wanted }
    await w.quiet()
    await settles(w, asked, story, played.some(step => /^(lose|damage) setup/.test(step)))
  }
  t.diagnostic(JSON.stringify(reached))
  for (const [state, times] of Object.entries(reached)) assert.ok(times > 5, `the runs reached "${state}" only ${times} times`)
})
