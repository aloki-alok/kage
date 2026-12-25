import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ownFactSessions } from '../own-fact-sessions.ts'
import { openStore } from '../store.ts'

const LANE = 'mac:kagelet-replies#side-kagelet-replies'

test('a session of a kagelet that takes handed work is kept only when it began that way, also after a hub restart', () => {
  const store = openStore(':memory:'), s = ownFactSessions(store, () => true)
  assert.equal(s.stale(LANE, 'old'), true, 'a session from before this record')
  assert.equal(s.stale(LANE, undefined), false)
  s.opened(LANE, 'new', { ownFacts: true, resumed: false })
  assert.equal(s.stale(LANE, 'new'), false)
  s.opened(LANE, 'new', { ownFacts: true, resumed: true })
  assert.equal(ownFactSessions(store, () => true).stale(LANE, 'new'), false)
})

test('a session that once ran with the owner\'s notes, or in a terminal, is not kept', () => {
  const store = openStore(':memory:')
  let takes = true
  const s = ownFactSessions(store, () => takes)
  s.opened(LANE, 'a', { ownFacts: true, resumed: false })
  takes = false
  assert.equal(s.stale(LANE, 'a'), false)
  s.opened(LANE, 'a', { ownFacts: false, resumed: true })
  takes = true
  assert.equal(s.stale(LANE, 'a'), true)
  s.opened(LANE, 'a', { ownFacts: true, resumed: true })
  assert.equal(s.stale(LANE, 'a'), true, 'resuming it does not clean it')
  s.opened(LANE, 'b', { ownFacts: true, resumed: false })
  s.held(LANE)
  assert.equal(s.stale(LANE, 'b'), true)
})
