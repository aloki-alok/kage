import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clockTime } from '../age-label.ts'

test('a time of day is written one way, on the 24 hour clock', () => {
  assert.equal(clockTime(new Date(2026, 11, 29, 14, 52)), '14:52')
  assert.equal(clockTime(new Date(2026, 11, 29, 0, 5)), '00:05')
})
