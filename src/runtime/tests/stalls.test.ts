import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stallWatch } from '../stalls.ts'

function setup() {
  const at = { ms: 0, cpuMs: 0, faults: 0 }, said: string[] = []
  const w = stallWatch({ read: () => ({ ...at }), say: l => said.push(l) })
  const pass = (ms: number, cpuMs = 0, faults = 0) => { at.ms += ms; at.cpuMs += cpuMs; at.faults += faults; w.beat() }
  return { pass, said }
}

test('a beat that comes on time, or a little late, says nothing', () => {
  const t = setup()
  for (const ms of [500, 520, 1400]) t.pass(ms)
  assert.deepEqual(t.said, [])
})
test('a long stall says how long, and a pause with almost no work is named as one, since a Mac asleep looks the same', () => {
  const t = setup()
  t.pass(500, 400, 90)
  t.pass(4500, 3900, 2)
  t.pass(6500, 120, 5000)
  assert.deepEqual(t.said, [
    'hub stalled 4000 ms: busy 3900 ms of it, 2 reads from swap or disk',
    'hub paused 6000 ms: the Mac slept, was short of memory, or the hub waited for a command (busy 120 ms, 5000 reads from swap or disk)',
  ])
})

test('a wait counts only the sleep inside it, and the sleep that ended a moment ago', () => {
  const at = { ms: 0, cpuMs: 0, faults: 0 }
  const w = stallWatch({ read: () => ({ ...at }), say: () => {}, clock: () => at.ms })
  const pass = (ms: number, cpuMs = 0) => { at.ms += ms; at.cpuMs += cpuMs; w.beat() }
  pass(600_000)
  pass(500)
  pass(300_000, 290_000)
  assert.equal(w.asleep(0, at.ms), 599_500)
  assert.equal(w.asleep(400_000, at.ms), 200_000)
  assert.equal(w.asleep(700_000, at.ms), 0)
  at.ms += 900_000
  assert.equal(w.asleep(at.ms - 900_000, at.ms), 899_500)
})
