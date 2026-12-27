import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canStep, cleanName, heroPieces, cleanPhone, phoneProblem, stepFrom, planSteps, STEPS } from '../firstrun.ts'

test('a shadow name keeps lowercase letters, digits and hyphens, at most 21', () => {
  assert.equal(cleanName('Kage Two!'), 'kagetwo')
  assert.equal(cleanName('a'.repeat(30)), 'a'.repeat(21))
  assert.equal(cleanName('ro-bot_9'), 'ro-bot9')
})

test('a step button pressed within 280 ms of the last step change does nothing, but a key or a later press moves on', () => {
  assert.equal(canStep(1000, 900, true), false)
  assert.equal(canStep(1300, 900, true), true)
  assert.equal(canStep(1000, 900, false), true)
})

test('setup asks for a name, notifications and where else to answer, and adds only the steps that have something to do', () => {
  assert.deepEqual(planSteps({ claude: false, review: false }), ['name', 'trust', 'notify', 'reach'])
  assert.deepEqual(planSteps({ claude: true, review: false }), ['name', 'trust', 'claude', 'notify', 'reach'])
  assert.deepEqual(planSteps({ claude: true, review: true }), [...STEPS])
})

test('a step move clamps at both ends of the plan, and a saved step that left the plan starts over', () => {
  const plan = planSteps({ claude: true, review: false })
  assert.equal(stepFrom(plan, 'name', -1), 'name')
  assert.equal(stepFrom(plan, 'name', 1), 'trust')
  assert.equal(stepFrom(plan, 'reach', 1), 'reach')
  assert.equal(stepFrom(plan, 'task', 1), 'name')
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
