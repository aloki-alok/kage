import { test } from 'node:test'
import assert from 'node:assert/strict'
import { phonesUp } from '../phones-up.ts'

function world(o: { wanted?: boolean; up?: boolean; startWorks?: boolean } = {}) {
  const w = { wanted: true, up: false, startWorks: true, started: 0, ...o }
  const job = phonesUp({ wanted: () => w.wanted, answers: async () => w.up, start: async () => { w.started++; w.up = w.startWorks } })
  return Object.assign(w, { look: async (times = 1) => { for (let i = 0; i < times; i++) await job.run(0) } })
}

test('after a restart with phones on, the server a phone talks to comes up by itself, once', async () => {
  const w = world()
  await w.look(3)
  assert.deepEqual([w.started, w.up], [1, true])
})

test('it stays closed when phones are off, and when the person closes it later', async () => {
  const off = world({ wanted: false })
  await off.look()
  off.wanted = true
  await off.look(3)
  assert.equal(off.started, 0)
  const open = world({ up: true })
  await open.look()
  open.up = false
  await open.look(3)
  assert.equal(open.started, 0)
  const early = world()
  await early.look()
  early.up = false
  await early.look(3)
  assert.equal(early.started, 1)
})

test('a start that fails is tried a few times, then left alone', async () => {
  const w = world({ startWorks: false })
  await w.look(20)
  assert.equal(w.started, 5)
})
