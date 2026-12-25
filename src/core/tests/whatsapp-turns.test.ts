import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chatTurns } from '../whatsapp-turns.ts'

const CHAT = '15550000002@c.us', HOUR = 60 * 60_000

function setup() {
  let now = 1_000_000
  const ran: string[] = []
  const turns = chatTurns({ maxMs: HOUR, now: () => now, answer: chat => { ran.push(chat) } })
  return { turns, ran, later: (ms: number) => { now += ms } }
}

test('with no task in the chat, the stand-in need not wait', () => {
  assert.equal(setup().turns.mustWait(CHAT), false)
})

test('a message that comes while a task runs is answered by the stand-in only if the task ends with no reply', () => {
  const s = setup()
  s.turns.started(CHAT, 'wa:1')
  assert.equal(s.turns.mustWait(CHAT), true)
  assert.deepEqual(s.ran, [])
  s.turns.over(CHAT, 'wa:1')
  assert.deepEqual(s.ran, [CHAT])
  assert.equal(s.turns.mustWait(CHAT), false)
})

test('a task that replied answered the waiting message too, so the stand-in drops it', () => {
  const s = setup()
  s.turns.started(CHAT, 'wa:1')
  s.turns.mustWait(CHAT)
  s.turns.sending(CHAT)(true)
  s.turns.over(CHAT, 'wa:1')
  assert.deepEqual(s.ran, [])
})

test('a message that comes after the reply still gets an answer', () => {
  const s = setup()
  s.turns.started(CHAT, 'wa:1')
  s.turns.sending(CHAT)(true)
  s.turns.mustWait(CHAT)
  s.turns.over(CHAT, 'wa:1')
  assert.deepEqual(s.ran, [CHAT])
})

test('a task that ends while its reply is still in the guard keeps the stand-in waiting for the outcome', () => {
  for (const [sent, ran] of [[true, []], [false, [CHAT]]] as const) {
    const s = setup()
    s.turns.started(CHAT, 'wa:1')
    s.turns.mustWait(CHAT)
    const done = s.turns.sending(CHAT)
    s.turns.over(CHAT, 'wa:1')
    assert.deepEqual(s.ran, [])
    done(sent)
    assert.deepEqual(s.ran, ran)
  }
})

test('with two tasks in one chat, the stand-in waits for both, and hearing one end twice changes nothing', () => {
  const s = setup()
  s.turns.started(CHAT, 'wa:1')
  s.turns.started(CHAT, 'wa:2')
  s.turns.mustWait(CHAT)
  s.turns.over(CHAT, 'wa:1')
  s.turns.over(CHAT, 'wa:1')
  assert.deepEqual(s.ran, [])
  s.turns.over(CHAT, 'wa:2')
  assert.deepEqual(s.ran, [CHAT])
})

test('an end that is never heard stops counting after the hour', () => {
  const s = setup()
  s.turns.started(CHAT, 'wa:1')
  s.later(HOUR)
  assert.equal(s.turns.mustWait(CHAT), false)
  s.turns.started(CHAT, 'wa:2')
  s.turns.mustWait(CHAT)
  s.turns.over(CHAT, 'wa:2')
  assert.deepEqual(s.ran, [CHAT])
})

test('the end of a task in another chat, or one never seen, does nothing', () => {
  const s = setup()
  s.turns.started(CHAT, 'wa:1')
  s.turns.mustWait(CHAT)
  s.turns.over('15550000003@c.us', 'wa:1')
  s.turns.sending('15550000003@c.us')(true)
  assert.deepEqual(s.ran, [])
})
