import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CLOSED_PAIRING, pairingStep } from '../phone-pairing.ts'
import { phoneDevices } from '../phone-devices.ts'
import type { Random } from '../phone-secret.ts'

const MIN = 60_000
type Pairing = typeof CLOSED_PAIRING
type Event = Parameters<typeof pairingStep>[1]

function fakeRandom(numbers: number[] = []): Random {
  let n = 0, h = 0
  return { below: () => numbers[n++] ?? 100_000 + n, hex: bytes => (++h).toString(16).padStart(bytes * 2, '0') }
}

function computer(numbers: number[] = []) {
  const random = fakeRandom(numbers)
  let pairing: Pairing = CLOSED_PAIRING
  const step = (event: Event, now: number) => {
    const next = pairingStep(pairing, event, now)
    pairing = next.pairing
    return next.reply
  }
  return {
    step,
    open: (now = 0) => step({ kind: 'open' }, now),
    ask(now = 0) {
      const reply = step({ kind: 'ask', login: 'owner@example.com', agent: 'iPhone', random }, now)
      assert.equal(reply.kind, 'asked')
      return reply as Extract<typeof reply, { kind: 'asked' }>
    },
    tryAsk: (now = 0) => step({ kind: 'ask', login: 'owner@example.com', agent: 'iPhone', random }, now),
    allow: (typed: string, now = 0) => step({ kind: 'allow', typed }, now),
    claim: (secret: string, now = 0) => step({ kind: 'claim', secret, devices: [], random }, now),
    look(now = 0) {
      const reply = step({ kind: 'look' }, now)
      assert.equal(reply.kind, 'computer')
      return reply as Extract<typeof reply, { kind: 'computer' }>
    },
  }
}

function open(numbers?: number[]) {
  const c = computer(numbers)
  c.open()
  return c
}

test('nothing pairs until the owner opens the window on the computer', () => {
  const c = computer()
  assert.equal(c.look().state, 'closed')
  assert.equal(c.tryAsk().kind, 'window-closed')
  assert.equal(c.allow('000000').kind, 'window-closed')
  assert.equal(c.claim('guess').kind, 'unknown')
})

test('a phone shows six digits, the owner types them, and only that phone gets a token', () => {
  const c = open([42])
  const phone = c.ask()
  assert.equal(phone.number, '000042')
  assert.equal(c.claim(phone.secret).kind, 'waiting')
  assert.equal(c.allow(' 000 042 ').kind, 'allowed')
  assert.equal(c.look().state, 'allowed')
  const paired = c.claim(phone.secret, 1)
  assert.equal(paired.kind, 'paired')
  if (paired.kind !== 'paired') return
  assert.equal(phoneDevices.use(paired.devices, paired.token, 2).device?.name, 'iPhone')
})

test('the computer is never told the number or the secret, so the owner has to read the phone', () => {
  const c = open([424242])
  const phone = c.ask()
  const view = JSON.stringify(c.look())
  assert.equal(view.includes('424242'), false)
  assert.equal(view.includes(phone.secret), false)
  assert.equal(view.includes('secretHash'), false)
})

test('the number alone gets a phone nothing: the result needs the secret from the start', () => {
  const c = open([42])
  c.ask()
  c.allow('000042')
  for (const guess of ['000042', '42', '', 'f'.repeat(64)]) assert.equal(c.claim(guess).kind, 'unknown', guess)
})

test('a second phone asking while the owner types does not take the first one\'s Allow', () => {
  const c = open([111111, 222222])
  const mine = c.ask(), other = c.ask()
  assert.equal(c.look().state, 'several-waiting')
  assert.equal(c.look().waiting.length, 2)
  const before = c.claim(mine.secret)
  assert.ok(before.kind === 'waiting' && before.others)
  c.allow('111111')
  assert.equal(c.claim(other.secret).kind, 'waiting')
  assert.equal(c.claim(mine.secret).kind, 'paired')
})

test('one phone waiting alone is told so', () => {
  const c = open()
  const phone = c.ask()
  const got = c.claim(phone.secret)
  assert.ok(got.kind === 'waiting' && !got.others)
  assert.equal(c.look().state, 'waiting')
})

test('a number works once, and the token is handed out once', () => {
  const c = open([42])
  const phone = c.ask()
  c.allow('000042')
  assert.equal(c.allow('000042').kind, 'wrong')
  assert.equal(c.claim(phone.secret).kind, 'paired')
  assert.equal(c.claim(phone.secret).kind, 'unknown')
  assert.equal(c.allow('000042').kind, 'wrong')
})

test('two phones never show the same number, and a used number is not handed out again', () => {
  const c = open([7, 7, 8, 7, 8, 9])
  assert.equal(c.ask().number, '000007')
  assert.equal(c.ask().number, '000008')
  c.allow('000007')
  assert.equal(c.ask().number, '000009')
})

test('a random source that only repeats itself is refused, not looped on', () => {
  const c = open(new Array<number>(200).fill(7))
  c.ask()
  assert.equal(c.tryAsk().kind, 'busy')
})

test('at most three phones wait, and a fourth is told to try later', () => {
  const c = open()
  c.ask(), c.ask(), c.ask()
  assert.equal(c.tryAsk().kind, 'busy')
  assert.equal(c.look().waiting.length, 3)
})

test('Allow must come within 5 minutes of the number showing', () => {
  const c = open([1, 2])
  const early = c.ask(10 * MIN)
  assert.equal(early.expiresAt, 15 * MIN)
  assert.equal(c.allow('000001', 15 * MIN - 1).kind, 'allowed')
  const late = c.ask(15 * MIN)
  assert.equal(c.allow('000002', 20 * MIN).kind, 'expired')
  assert.equal(c.claim(late.secret, 20 * MIN).kind, 'expired')
  assert.equal(c.look(20 * MIN).state, 'expired')
})

test('an allowed phone that never comes back loses its place after 5 minutes', () => {
  const c = open([1])
  const phone = c.ask()
  c.allow('000001', MIN)
  assert.equal(c.claim(phone.secret, 6 * MIN).kind, 'expired')
})

test('five wrong numbers close the window, and the right one no longer works', () => {
  const c = open([42])
  const phone = c.ask()
  for (const left of [4, 3, 2, 1]) assert.deepEqual(c.allow('999999'), { kind: 'wrong', left })
  assert.equal(c.allow('999999').kind, 'too-many-tries')
  assert.equal(c.allow('000042').kind, 'too-many-tries')
  assert.equal(c.claim(phone.secret).kind, 'too-many-tries')
  assert.equal(c.tryAsk().kind, 'too-many-tries')
  assert.equal(c.look().state, 'too-many-tries')
  c.open()
  assert.equal(c.look().triesLeft, 5)
})

test('typing something that is not six digits costs no try', () => {
  const c = open()
  c.ask()
  for (const typed of ['', '12345', '1234567', 'abcdef', '12345x']) assert.equal(c.allow(typed).kind, 'not-a-number', typed)
  assert.equal(c.look().triesLeft, 5)
})

test('closing the computer window ends every waiting phone', () => {
  const c = open([42])
  const phone = c.ask()
  c.step({ kind: 'close' }, 1)
  assert.equal(c.claim(phone.secret, 2).kind, 'window-closed')
  assert.equal(c.allow('000042', 2).kind, 'window-closed')
  assert.equal(c.look(2).state, 'closed')
})

test('a phone the owner already allowed still gets in after the window closes, and not after a new one opens', () => {
  const closed = open([1])
  const kept = closed.ask()
  closed.allow('000001')
  closed.step({ kind: 'close' }, 1)
  assert.equal(closed.claim(kept.secret, 2).kind, 'paired')
  const reopened = open([1])
  const dropped = reopened.ask()
  reopened.allow('000001')
  reopened.open(1)
  assert.equal(reopened.claim(dropped.secret, 2).kind, 'unknown')
})

test('a forgotten window closes itself after 30 minutes', () => {
  const c = open()
  assert.equal(c.look(30 * MIN - 1).state, 'no-phone')
  assert.equal(c.tryAsk(30 * MIN).kind, 'window-closed')
})

test('the owner can turn a waiting phone away', () => {
  const c = open([42])
  const phone = c.ask()
  c.step({ kind: 'refuse', id: c.look().waiting[0]!.id }, 0)
  assert.equal(c.look().state, 'refused')
  assert.equal(c.claim(phone.secret).kind, 'refused')
  assert.equal(c.allow('000042').kind, 'wrong')
})

test('a clock that goes back closes everything, so it cannot buy more time', () => {
  const c = open([1, 2])
  const allowed = c.ask(10 * MIN), waiting = c.ask(10 * MIN)
  c.allow('000001', 11 * MIN)
  assert.equal(c.allow('000002', 5 * MIN).kind, 'window-closed')
  assert.equal(c.claim(waiting.secret, 12 * MIN).kind, 'window-closed')
  assert.equal(c.claim(allowed.secret, 12 * MIN).kind, 'window-closed')
})

test('a clock correction of a second or two is not a clock going back, and time never runs backwards', () => {
  const c = open([42])
  c.ask(10 * MIN)
  c.look(15 * MIN - 1000)
  assert.equal(c.allow('000042', 15 * MIN - 2500).kind, 'allowed')
  const late = open([42])
  late.ask(0)
  late.look(5 * MIN)
  assert.equal(late.allow('000042', 5 * MIN - 1500).kind, 'expired')
})

test('a number shown near the end of the window keeps its full 5 minutes, and no new phone joins', () => {
  const c = open([42])
  const phone = c.ask(29 * MIN)
  assert.equal(c.tryAsk(31 * MIN).kind, 'window-closed')
  assert.equal(c.claim(phone.secret, 31 * MIN).kind, 'waiting')
  assert.equal(c.allow('000042', 34 * MIN - 1).kind, 'allowed')
  assert.equal(c.look(34 * MIN).state, 'allowed')
  assert.equal(c.tryAsk(34 * MIN).kind, 'window-closed')
})

test('a number shown just after a clock correction counts its 5 minutes from the latest time seen', () => {
  const c = open()
  c.look(10 * MIN)
  assert.equal(c.ask(10 * MIN - 1500).expiresAt, 15 * MIN)
})

test('Deny after Allow still stops the phone', () => {
  const c = computer([123_456])
  c.open()
  const asked = c.ask()
  const view = c.look()
  c.allow('123456')
  c.step({ kind: 'refuse', id: view.waiting[0]!.id }, 0)
  assert.equal(c.claim(asked.secret).kind, 'refused')
})

test('the computer hears that a phone it let in is coming, until that phone joins or is turned away', () => {
  for (const end of ['joins', 'turned away'] as const) {
    const c = computer()
    c.open()
    const first = c.ask(), firstId = c.look().waiting[0]!.id
    assert.equal(c.look().coming, false)
    c.allow(first.number)
    c.ask()
    assert.deepEqual([c.look().state, c.look().coming], ['waiting', true])
    c.step({ kind: 'refuse', id: c.look().waiting[0]!.id }, 0)
    assert.deepEqual([c.look().state, c.look().coming], ['refused', true])
    if (end === 'joins') c.claim(first.secret)
    else c.step({ kind: 'refuse', id: firstId }, 0)
    assert.equal(c.look().coming, false, end)
  }
})
