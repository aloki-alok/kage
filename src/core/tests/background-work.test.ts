import { test } from 'node:test'
import assert from 'node:assert/strict'
import { endTurn, noWork, letGo, nowRunning, inBackground, BACKGROUND_MAX_MS } from '../background-work.ts'

const running = <T>(w: ReturnType<typeof noWork<T>>, ...ids: string[]) => { w.running = ids }

test('a message whose turn started no background work ends with the turn', () => {
  assert.deepEqual(endTurn(noWork<string>(), ['thanks']), ['thanks'])
})

test('a message waits for the work its turn started, and ends with the turn that work wakes', () => {
  const w = noWork<string>()
  running(w, 'tests')
  assert.deepEqual(endTurn(w, ['merge it']), [])
  running(w)
  assert.deepEqual(endTurn(w, []), ['merge it'])
  assert.deepEqual(endTurn(w, []), [])
})

test('work left running by an earlier turn, such as a dev server, holds no later message', () => {
  const w = noWork<string>()
  running(w, 'server')
  assert.deepEqual(endTurn(w, ['start it']), [])
  assert.deepEqual(endTurn(w, ['thanks']), ['thanks'])
})

test('a message goes on waiting when the turn its work wakes starts more work', () => {
  const w = noWork<string>()
  running(w, 'ci 1')
  endTurn(w, ['merge it'])
  running(w, 'ci 2')
  assert.deepEqual(endTurn(w, []), [])
  running(w)
  assert.deepEqual(endTurn(w, []), ['merge it'])
})

test('a session that closes lets go of every waiting message, once, and a new one starts with no work', () => {
  const w = noWork<string>()
  running(w, 'tests')
  endTurn(w, ['merge it'])
  assert.deepEqual([letGo(w), letGo(w)], [['merge it'], []])
  assert.deepEqual(endTurn(w, ['thanks']), ['thanks'])
})

test('a command left running keeps its session busy for two hours, counted from when it started', () => {
  const w = noWork<string>()
  nowRunning(w, ['b1'], 1_000)
  nowRunning(w, ['b1', 'b2'], 5_000)
  assert.equal(inBackground(w, 1_000 + BACKGROUND_MAX_MS - 1), true)
  assert.equal(inBackground(w, 1_000 + BACKGROUND_MAX_MS), false)
  assert.equal(BACKGROUND_MAX_MS, 2 * 3600_000)
  nowRunning(w, [], 6_000)
  assert.equal(inBackground(w, 6_000), false)
  nowRunning(w, ['b3'], 9_000)
  assert.equal(inBackground(w, 9_000 + BACKGROUND_MAX_MS - 1), true)
})
