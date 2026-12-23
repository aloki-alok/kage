import { test } from 'node:test'
import assert from 'node:assert/strict'
import { talkLabel } from '../talk-label.ts'

test('a talk says to go ahead only once the microphone is open', () => {
  assert.equal(talkLabel('connecting', false, false), 'Connecting')
  assert.equal(talkLabel('connecting', true, false), 'Connecting, go ahead')
  assert.equal(talkLabel('connecting', true, true), 'Muted. Kage can’t hear you.')
  assert.equal(talkLabel('listening', true, false), 'Listening')
})
