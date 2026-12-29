import { test } from 'node:test'
import assert from 'node:assert/strict'
import { jobRunner, runJobs, settledAt } from '../jobs.ts'

const tick = () => new Promise(r => setImmediate(r))
test('each job runs on its own period, and the first tick runs none until a period has passed', () => {
  const ran: string[] = []
  const j = jobRunner([{ name: 'fast', every: 20_000, run: () => void ran.push('fast') }, { name: 'slow', every: 60_000, run: () => void ran.push('slow') }], 0)
  j.tick(10_000)
  j.tick(20_000)
  j.tick(40_000)
  j.tick(60_000)
  assert.deepEqual(ran, ['fast', 'fast', 'fast', 'slow'])
})
test('a job that throws or rejects is logged and runs again next period; the others still run', async () => {
  const errors: string[] = []
  let ok = 0
  const j = jobRunner([
    { name: 'bad', every: 10, run: () => { throw new Error('boom') } },
    { name: 'sad', every: 10, run: async () => { throw new Error('later') } },
    { name: 'good', every: 10, run: () => void ok++ },
  ], 0, (name, e) => errors.push(`${name}: ${(e as Error).message}`))
  j.tick(10)
  await tick()
  j.tick(20)
  await tick()
  assert.equal(ok, 2)
  assert.deepEqual(errors, ['bad: boom', 'sad: later', 'bad: boom', 'sad: later'])
})
test('a slow async job is never started twice at once', async () => {
  let starts = 0
  let finish!: () => void
  const j = jobRunner([{ name: 'post', every: 10, run: () => { starts++; return new Promise<void>(r => { finish = r }) } }], 0)
  j.tick(10)
  j.tick(20)
  assert.equal(starts, 1)
  finish()
  await tick()
  j.tick(30)
  assert.equal(starts, 2)
})

test('a job that holds the hub for a second or more is named in the log, and a slow job that waits is not', async () => {
  const held: [string, number][] = [], at = { ms: 0 }
  const r = jobRunner([
    { name: 'heavy', every: 1, run: () => { at.ms += 1500 } },
    { name: 'light', every: 1, run: () => { at.ms += 20 } },
    { name: 'waits', every: 1, run: async () => { await Promise.resolve(); at.ms += 5000 } },
    { name: 'breaks', every: 1, run: () => { at.ms += 2000; throw new Error('x') } },
  ], 0, () => {}, { clock: () => at.ms, say: (name, ms) => held.push([name, ms]) })
  r.tick(10)
  await new Promise(done => setImmediate(done))
  assert.deepEqual(held, [['heavy', 1500], ['breaks', 2000]])
})

test('a job that needs a settled computer waits after a wake, then runs at once, while the others keep time', () => {
  const ran: string[] = [], settled = { now: false }
  const j = jobRunner([{ name: 'bridge', every: 10, settled: true, run: () => void ran.push('bridge') }, { name: 'note', every: 10, run: () => void ran.push('note') }], 0, undefined, undefined, () => settled.now)
  j.tick(10)
  assert.deepEqual(ran, ['note'])
  settled.now = true
  j.tick(11)
  assert.deepEqual(ran, ['note', 'bridge'])
})

test('a computer is settled once it was awake for three minutes', () => {
  const MIN = 60_000, wokeAt = 10 * MIN
  const asleep = (from: number, to: number) => Math.max(0, Math.min(to, wokeAt) - from)
  assert.deepEqual([wokeAt + MIN, wokeAt + 3 * MIN].map(now => settledAt(asleep, now)), [false, true])
})

test('on a computer that never settles, the job still runs after half an hour of awake time', () => {
  let ran = 0
  const j = jobRunner([{ name: 'doctor', every: 10_000, settled: true, run: () => void ran++ }], 0, undefined, undefined, () => false)
  for (let t = 1; t <= 180; t++) j.tick(t * 10_000)
  assert.equal(ran, 0)
  j.tick(181 * 10_000)
  j.tick(182 * 10_000)
  assert.equal(ran, 1)
})

test('the hub asks its sleep watch before it runs a job that needs a settled computer', t => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 0 })
  let ran = 0, slept = 60_000
  const timer = runJobs([{ name: 'doctor', every: 10_000, settled: true, run: () => void ran++ }], { start: () => setInterval(() => {}, 1e9), asleep: () => slept })
  t.mock.timers.tick(20_000)
  assert.equal(ran, 0)
  slept = 0
  t.mock.timers.tick(10_000)
  assert.equal(ran, 1)
  clearInterval(timer)
})
