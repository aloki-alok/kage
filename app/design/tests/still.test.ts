import { test } from 'node:test'
import assert from 'node:assert/strict'
import { STILL_MS, keyed, pressed, released, see, seenAs, type Place, type Seen } from '../still.ts'

const at = (y: number): Place => ({ x: 100, y, w: 300, h: 48 })

function watched(places: readonly (Place | undefined)[], words = 'q\nYes', every = 16) {
  let seen: Seen | undefined
  places.forEach((place, i) => { seen = see(seen, place, words, i * every) })
  return { seen, now: (places.length - 1) * every }
}

const stillFor = (ms: number) => watched(Array.from({ length: Math.ceil(ms / 16) + 1 }, () => at(200)))

test('a button counts only after it has been still for the set time', () => {
  const short = stillFor(STILL_MS - 40), long = stillFor(STILL_MS)
  assert.equal(pressed(short.seen, short.now), undefined)
  assert.ok(pressed(long.seen, long.now))
})

test('the same place and words keep their time while nobody watches', () => {
  const seen = watched(Array.from({ length: 40 }, () => at(200))).seen
  assert.ok(pressed(see(seen, at(200), 'q\nYes', 5_000), 5_000))
})

test('two questions with the same words are two, and so is a changed detail', () => {
  assert.notEqual(seenAs('k1', 'Allow once', 'Allow this command?', 'rm a'), seenAs('k2', 'Allow once', 'Allow this command?', 'rm a'))
  assert.notEqual(seenAs('k1', 'Allow once', 'Allow this command?', 'rm a'), seenAs('k1', 'Allow once', 'Allow this command?', 'rm b'))
})

test('a move, a hidden moment or new words start the time again', () => {
  const calm = Array.from({ length: 40 }, () => at(200))
  for (const last of [at(148), undefined]) assert.equal(pressed(watched([...calm, last]).seen, 700), undefined)
  const seen = watched(calm).seen
  assert.equal(pressed(see(seen, at(200), 'another\nYes', 700), 700), undefined)
})

test('slow drift is a move, and a pressed button that shrinks around its middle is not', () => {
  const drift = watched(Array.from({ length: 60 }, (_, i) => at(200 + i)))
  assert.equal(pressed(drift.seen, drift.now), undefined)
  const shrunk = watched([...Array.from({ length: 40 }, () => at(200)), at(201)])
  assert.ok(pressed(shrunk.seen, shrunk.now))
})

test('a release counts only on the same words in the same place', () => {
  const down = stillFor(STILL_MS).seen
  assert.equal(released(down, at(200), 'q\nYes'), true)
  assert.equal(released(down, at(252), 'q\nYes'), false)
  assert.equal(released(down, at(200), 'other\nYes'), false)
  assert.equal(released(down, undefined, 'q\nYes'), false)
  assert.equal(released(undefined, at(200), 'q\nYes'), false)
})

test('a key or a screen reader answers the question that had focus, and a held key answers nothing', () => {
  const a = {}, b = {}
  assert.equal(keyed({ card: a, repeat: false }, b, a), true)
  assert.equal(keyed({ card: b, repeat: false }, a, a), false)
  assert.equal(keyed({ card: a, repeat: true }, a, a), false)
  assert.equal(keyed(undefined, a, a), true)
  assert.equal(keyed(undefined, b, a), false)
  assert.equal(keyed(undefined, null, a), true)
})

const SEED = 20261224, RUNS = 4000

function random(seed: number) {
  let state = seed
  return (below: number) => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return Math.floor((state / 2 ** 32) * below) }
}

type Card = { id: string; question: string; detail: number; button: object }
const ROW = 54, HIGH = 48
const card = (n: number): Card => ({ id: `c${n}`, question: n % 2 ? 'Allow this command?' : 'Go ahead?', detail: 0, button: {} })
const words = (c: Card) => seenAs(c.id, 'Yes', c.question, String(c.detail))

function world(roll: (below: number) => number) {
  let cards = [card(0), card(1), card(2), card(3)], top = 100, made = 4, now = 0
  const seen = new Map<object, Seen>(), frames: { at: number; cards: Card[]; words: string[]; top: number }[] = []
  const placeOf = (i: number): Place => ({ x: 100, y: top + i * ROW + HIGH / 2, w: 300, h: HIGH })
  const under = <T>(y: number, list: readonly T[], from = top) => list.find((_, i) => y >= from + i * ROW && y < from + i * ROW + HIGH)
  const paint = (wait: number) => {
    now += wait
    frames.push({ at: now, cards: [...cards], words: cards.map(words), top })
    cards.forEach((c, i) => { const next = see(seen.get(c.button), placeOf(i), words(c), now); if (next) seen.set(c.button, next) })
  }
  const moves = [
    () => { top += roll(200) - 100 },
    () => { top += roll(9) - 4 },
    () => { cards = cards.filter((_, i) => i !== roll(cards.length)) },
    () => { cards.splice(roll(cards.length + 1), 0, card(made++)) },
    () => { cards = [...cards.slice(1), ...cards.slice(0, 1)] },
    () => { const c = cards[roll(cards.length)]; if (c) c.detail++ },
  ]
  const move = () => moves[roll(moves.length)]?.()
  const live = (steps: number) => { for (let i = 0; i < steps; i++) { if (roll(30) === 0) move(); paint(roll(50) === 0 ? 100 + roll(400) : 16) } }
  return {
    live, move, paint, frames,
    time: () => now,
    under: (y: number) => under(y, cards),
    wordsUnder: (y: number, frame: (typeof frames)[number]) => under(y, frame.words, frame.top),
    press: (c: Card) => pressed(see(seen.get(c.button), placeOf(cards.indexOf(c)), words(c), now), now),
    release: (down: Seen | undefined, c: Card) => released(down, placeOf(cards.indexOf(c)), words(c)),
  }
}

test(`over ${RUNS} random runs of moves and taps, no answer goes to a question that was not under the finger (seed ${SEED})`, () => {
  const roll = random(SEED)
  let sent = 0, refused = 0
  for (let run = 0; run < RUNS; run++) {
    const w = world(roll)
    w.paint(16)
    w.live(20 + roll(100))
    const y = 100 + roll(4 * ROW)
    if (roll(3) === 0) { w.move(); if (roll(2) === 0) w.paint(16) }
    const aimed = w.under(y)
    if (!aimed) continue
    const touched = w.time(), down = w.press(aimed)
    w.live(roll(12))
    if (roll(4) === 0) w.move()
    const lifted = w.under(y)
    if (lifted !== aimed || !w.release(down, lifted)) { refused++; continue }
    sent++
    const answered = words(lifted)
    for (const frame of w.frames.filter(f => f.at >= touched - STILL_MS && f.at <= touched)) assert.equal(w.wordsUnder(y, frame) ?? answered, answered, `run ${run}`)
    const before = w.frames.filter(f => f.at <= touched - STILL_MS).at(-1)
    assert.ok(before?.words.includes(answered), `run ${run} was accepted on a button newer than the set time`)
  }
  assert.ok(sent > RUNS / 10 && refused > RUNS / 20, `${sent} sent, ${refused} refused`)
})
