import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initials } from '../initials.ts'

test('the round button shows the first letter of up to two words', () => {
  assert.equal(initials('sam rivera jones'), 'SR')
  assert.equal(initials('  '), '')
})

test('an emoji is kept whole, even one made of several code points', () => {
  assert.equal(initials('🚀 Sam'), '🚀S')
  assert.equal(initials('👩‍💻'), '👩‍💻')
  assert.equal(initials('🇮🇳 Team'), '🇮🇳T')
})
