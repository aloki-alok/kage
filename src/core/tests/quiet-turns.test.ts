import { test } from 'node:test'
import assert from 'node:assert/strict'
import { quietTurns, type WatchedTurn } from '../quiet-turns.ts'
import type { Task } from '../task.ts'

const MIN = 60_000
const task = { type: 'task', content: 'x', fromOwner: false, meta: { channel: 'C0TEST1', thread_ts: '5.000', place: '#ops', permalink: '' }, origin: { channel: 'C0TEST1', ts: '6.000' } } as Task
const turn = (o: Partial<WatchedTurn> = {}): WatchedTurn => ({ key: 'C0TEST1:5.000', turn: 'u1', beat: 1, waiting: false, working: false, tasks: [task], ...o })

function watch() {
  const said: number[] = []
  const see = quietTurns((_tasks, ms) => said.push(ms / MIN))
  let now = 0
  return {
    said,
    pass(minutes: number, o: Partial<WatchedTurn> | ((minute: number) => Partial<WatchedTurn>) = {}, paused = false) {
      for (let i = 0; i < minutes; i++) see([turn(typeof o === 'function' ? o(i) : o)], now += MIN, paused)
    },
    jump(minutes: number) { see([turn()], now += minutes * MIN, false) },
    end() { see([], now += MIN, false) },
  }
}

test('a turn with no progress for 30 minutes is reported, once', () => {
  const w = watch()
  w.pass(30)
  assert.deepEqual(w.said, [])
  w.pass(1)
  assert.deepEqual(w.said, [30])
  w.pass(19 * 60)
  assert.deepEqual(w.said, [30])
})

test('a turn that keeps making progress stays quiet', () => {
  const w = watch()
  w.pass(120, i => ({ beat: Math.floor(i / 20) }))
  assert.deepEqual(w.said, [])
})

test('a turn waiting on an approval card stays quiet, and its clock starts again after the answer', () => {
  const w = watch()
  w.pass(600, { waiting: true })
  w.pass(29)
  assert.deepEqual(w.said, [])
  w.pass(1)
  assert.deepEqual(w.said, [30])
})

test('a long step that is still running stays quiet for two hours', () => {
  const w = watch()
  w.pass(120, { working: true })
  assert.deepEqual(w.said, [])
  w.pass(1, { working: true })
  assert.deepEqual(w.said, [120])
})

test('a usage limit pause stays quiet', () => {
  const w = watch()
  w.pass(600, {}, true)
  assert.deepEqual(w.said, [])
})

test('time the computer slept does not count', () => {
  const w = watch()
  w.pass(10)
  w.jump(19 * 60)
  w.pass(10)
  assert.deepEqual(w.said, [])
  w.pass(11)
  assert.deepEqual(w.said, [30])
})

test('a new turn in the same thread starts its own clock', () => {
  const w = watch()
  w.pass(25)
  w.pass(25, { turn: 'u2' })
  w.end()
  w.pass(25, { turn: 'u2' })
  assert.deepEqual(w.said, [])
})

test('a request already reported is not reported again when its turn comes back as a woken one', () => {
  const w = watch()
  w.pass(31)
  w.end()
  w.pass(60, { turn: 'woken' })
  assert.deepEqual(w.said, [30])
})

test('a later request in the same session is still reported', () => {
  const w = watch()
  w.pass(31)
  w.end()
  w.pass(31, { turn: 'u2', tasks: [{ ...task }] })
  assert.deepEqual(w.said, [30, 30])
})
