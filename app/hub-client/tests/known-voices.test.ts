import { test } from 'node:test'
import assert from 'node:assert/strict'
import { whoIsKnown, whoWords } from '../known-voices.ts'

test('the row says who Kage knows, and is plain that it answers everyone while the check is off', () => {
  assert.equal(whoIsKnown({ on: true, taught: true, others: [] }), 'Knows your voice')
  assert.equal(whoIsKnown({ on: true, taught: true, others: ['Asha'] }), 'Knows you and Asha')
  assert.equal(whoIsKnown({ on: false, taught: true, others: ['Asha', 'Ben'] }), 'Knows you and 2 others, but still answers everyone')
})

test('a voice is called by its name only when it is not the owner', () => {
  assert.equal(whoWords({ mine: true, score: 0.8 }), 'That is you')
  assert.equal(whoWords({ mine: false, score: 0.2, name: 'Asha' }), 'That is Asha')
  assert.equal(whoWords({ mine: false, score: 0.1 }), 'Someone else')
})
