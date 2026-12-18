import { test } from 'node:test'
import assert from 'node:assert/strict'
import { visibleSteps } from '../steps-view.ts'

const steps = Array.from({ length: 9 }, (_, i) => ({ id: `s${i + 1}` }))

test('a long run shows its last six steps and counts the rest', () => {
  const view = visibleSteps(steps, false)
  assert.deepEqual(view.shown.map(s => s.id), ['s4', 's5', 's6', 's7', 's8', 's9'])
  assert.equal(view.hidden, 3)
})

test('show all hides nothing, and a short run never says it hides anything', () => {
  assert.equal(visibleSteps(steps, true).hidden, 0)
  assert.equal(visibleSteps(steps.slice(0, 4), false).hidden, 0)
  assert.equal(visibleSteps([], false).shown.length, 0)
})
