import { test } from 'node:test'
import assert from 'node:assert/strict'
import { heardIn, repliedSince, sayAgain } from '../announce.ts'
import type { ChatItem } from '../chat.ts'

const reply = (n: number): ChatItem => ({ kind: 'reply', key: `reply-${n}`, text: 'x', at: n })
const asked = (n: number): ChatItem => ({ kind: 'asked', key: `asked-${n}`, text: 'x', at: n })

test('opening a chat, going to another one and loading older messages announce nothing', () => {
  assert.equal(repliedSince(heardIn('a', [], false), 'a', [asked(1), reply(2)]), false)
  assert.equal(repliedSince(heardIn('a', [reply(2)], true), 'b', [reply(9)]), false)
  assert.equal(repliedSince(heardIn('a', [reply(2)], true), 'a', [asked(0), reply(1), reply(2)]), false)
})

test('each new reply is announced, also the first one in an empty chat and one that a step follows', () => {
  assert.equal(repliedSince(heardIn('a', [reply(2)], true), 'a', [reply(2), reply(3)]), true)
  assert.equal(repliedSince(heardIn('a', [], true), 'a', [asked(1), reply(2)]), true)
  assert.equal(repliedSince(heardIn('a', [reply(2)], true), 'a', [reply(2), reply(3), { kind: 'wake', key: 'wake-4', text: 'x', at: 4 }]), true)
  assert.equal(repliedSince(heardIn('a', [reply(2)], true), 'a', [reply(2), asked(3)]), false)
})

test('the same words twice in a row still change the text, so a screen reader says them again', () => {
  const once = sayAgain('', 'Kage replied'), twice = sayAgain(once, 'Kage replied')
  assert.equal(once, 'Kage replied')
  assert.notEqual(twice, once)
  assert.equal(twice.trim(), 'Kage replied')
  assert.equal(sayAgain(twice, 'Kage replied'), once)
})
