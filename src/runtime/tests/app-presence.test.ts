import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appPresence } from '../app-presence.ts'

test('the app is present for 30 seconds after the last sign it was watching, and not before the first', () => {
  let now = 1_000_000
  const p = appPresence(() => now)
  assert.equal(p.present(), false)
  p.seen()
  now += 29_000
  assert.equal(p.present(), true)
  now += 2_000
  assert.equal(p.present(), false)
  p.seen()
  assert.equal(p.present(), true)
})
