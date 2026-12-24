import { test } from 'node:test'
import assert from 'node:assert/strict'
import { retrySecrets } from '../secret-retry.ts'

function clock() {
  const waits: number[] = [], due: (() => void)[] = []
  const later = (ms: number, run: () => void) => { waits.push(ms); due.push(run) }
  const tick = async () => { due.shift()?.(); await new Promise(r => setImmediate(r)) }
  return { waits, due, later, tick }
}

test('it tries again further apart, and says once when every command answers', async () => {
  const c = clock(), ran: string[] = []
  let unlocked = false, back = 0, gaveUp = 0
  retrySecrets({ commands: ['one', 'two'], run: async cmd => { ran.push(cmd); return unlocked }, later: c.later, back: () => back++, gaveUp: () => gaveUp++ })
  assert.deepEqual(ran, [], 'nothing runs at once: the start just ran them')
  await c.tick(); await c.tick()
  assert.deepEqual(ran, ['one', 'one'], 'a command that fails stops the round, so one prompt at a time')
  unlocked = true
  await c.tick()
  assert.deepEqual([ran.slice(2), back, gaveUp, c.due.length], [['one', 'two'], 1, 0, 0])
  assert.deepEqual(c.waits.slice(0, 3), [30_000, 60_000, 120_000])
})

test('it stops after a day of trying and says so once', async () => {
  const c = clock()
  let gaveUp = 0
  retrySecrets({ commands: ['one'], run: async () => false, later: c.later, back: () => assert.fail('nothing came back'), gaveUp: () => gaveUp++ })
  for (let i = 0; i < 100; i++) await c.tick()
  assert.equal(gaveUp, 1)
  assert.ok(c.waits.length <= 30, `${c.waits.length} tries`)
  const day = c.waits.reduce((a, b) => a + b, 0)
  assert.ok(day > 12 * 3_600_000 && day < 36 * 3_600_000, `${day / 3_600_000} hours`)
})
