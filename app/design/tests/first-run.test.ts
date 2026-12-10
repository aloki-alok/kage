import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canStep, cleanName, heroPieces, cleanPhone, phoneProblem, shadowName, stepFrom, STEPS } from '../firstrun.ts'

test('a shadow name keeps lowercase letters, digits and hyphens, at most 20, and falls back to kage', () => {
  assert.equal(cleanName('Kage Two!'), 'kagetwo')
  assert.equal(cleanName('a'.repeat(30)), 'a'.repeat(20))
  assert.equal(cleanName('ro-bot_9'), 'ro-bot9')
  assert.equal(shadowName(''), 'kage')
  assert.equal(shadowName('Sol'), 'sol')
})

test('a step button pressed within 280 ms of the last step change does nothing, but a key or a later press moves on', () => {
  assert.equal(canStep(1000, 900, true), false)
  assert.equal(canStep(1300, 900, true), true)
  assert.equal(canStep(1000, 900, false), true)
})

test('steps clamp at both ends and name six steps', () => {
  assert.equal(STEPS.length, 6)
  assert.equal(stepFrom(0, -1), 0)
  assert.equal(stepFrom(5, 1), 5)
  assert.equal(stepFrom(2, 1), 3)
})

test('a phone number may be empty, and otherwise needs 7 to 15 digits with its country code', () => {
  assert.equal(phoneProblem(''), undefined)
  assert.equal(phoneProblem('+1 555 010 0000'), undefined)
  assert.equal(typeof phoneProblem('12'), 'string')
  assert.equal(typeof phoneProblem('5550100000'), 'string')
  assert.equal(cleanPhone('+1 (555) 010-0000 ext 5'), '+1 (555) 010-0000  5')
})

test('the welcome scatters 40 pieces around the word, the same ones every time, flying in from where they sit', () => {
  const a = heroPieces(), b = heroPieces()
  assert.equal(a.length, 40)
  assert.deepEqual(a, b)
  for (const p of a) {
    assert.equal(p.dx, 220 - p.x)
    assert.equal(p.dy, 100 - p.y)
    assert.ok(p.opacity >= 0.18 && p.opacity <= 0.78)
  }
  assert.ok(a.some(p => p.mark !== undefined) && a.some(p => p.mark === undefined))
})
