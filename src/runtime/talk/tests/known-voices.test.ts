import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { knownVoices } from '../known-voices.ts'
import { fetchModel } from '../voice-model.ts'

function setup(t: TestContext, awake = true) {
  const room = mkdtempSync(join(tmpdir(), 'kage-voices-'))
  let woken = 0, loading = Promise.resolve()
  t.after(() => rmSync(room, { recursive: true, force: true }))
  const known = knownVoices(room, { awake: () => awake, ready: () => { woken++; return loading }, close: () => {}, voiceOf: async pcm => pcm[0]! > 5000 ? [0, 1, 0] : [1, 0, 0] })
  const step = (name: Parameters<typeof known.step>[0], params = {}, clip = Buffer.alloc(0)) => known.step(name, new URLSearchParams(params), clip)
  const hold = () => { const { promise, resolve } = Promise.withResolvers<void>(); loading = promise; return resolve }
  return { room, known, step, hold, woken: () => woken }
}
const spoken = (level: number, seconds = 9) => Buffer.from(new Int16Array(16_000 * seconds).fill(level).buffer)
const me = spoken(3000), someone = spoken(9000)

test('a taught voice changes nothing until the owner turns the check on, and turning it off keeps the voice', async t => {
  const { known, step } = setup(t)
  assert.deepEqual(await step('voices'), { on: false, taught: false, others: [] })
  assert.deepEqual(await step('teach', {}, me), { on: false, taught: true, others: [] })
  assert.equal(await known.whose(someone), undefined)
  assert.deepEqual(await step('only-me', { on: '1' }), { on: true, taught: true, others: [] })
  assert.equal((await known.whose(someone))?.mine, false)
  assert.equal((await known.whose(me))?.mine, true)
  assert.deepEqual(await step('only-me', { on: '0' }), { on: false, taught: true, others: [] })
})

test('the check cannot be turned on, and nobody else can be added, before the owner is known', async t => {
  const { step } = setup(t)
  await assert.rejects(step('only-me', { on: '1' }), /Teach Kage your voice first/)
  await assert.rejects(step('teach', { name: 'Asha' }, someone), /your own voice first/)
})

test('another person is named when they speak, and can be removed alone', async t => {
  const { step } = setup(t)
  await step('teach', {}, me)
  assert.deepEqual(await step('teach', { name: 'Asha' }, someone), { on: false, taught: true, others: ['Asha'] })
  assert.deepEqual(await step('whose', {}, someone), { whose: { mine: false, score: 0, name: 'Asha' } })
  assert.deepEqual(await step('forget', { name: 'Asha' }), { on: false, taught: true, others: [] })
})

test('the voice file is private, and forgetting deletes it', async t => {
  const { room, step } = setup(t)
  await step('teach', {}, me)
  assert.equal(statSync(join(room, 'voices.json')).mode & 0o777, 0o600)
  assert.deepEqual(await step('forget'), { on: false, taught: false, others: [] })
  assert.deepEqual(readdirSync(room), [])
})

test('a short reading is refused and leaves the saved voice alone', async t => {
  const { room, step } = setup(t)
  await step('teach', {}, me)
  const before = readFileSync(join(room, 'voices.json'), 'utf8')
  await assert.rejects(step('teach', {}, spoken(9000, 2)), /too little speech/)
  assert.equal(readFileSync(join(room, 'voices.json'), 'utf8'), before)
})

test('a damaged download is refused, a good one is fetched once, and one that broke on disk is fetched again', async t => {
  const { room } = setup(t), sha = createHash('sha256').update('model').digest('hex')
  await assert.rejects(fetchModel(room, async () => new Response('half'), sha), /damaged/)
  assert.deepEqual(readdirSync(room), [])
  const file = await fetchModel(room, async () => new Response('model'), sha)
  assert.equal(await fetchModel(room, async () => { throw new Error('asked again') }, sha), file)
  writeFileSync(file, 'x')
  await fetchModel(room, async () => new Response('model'), sha)
  assert.equal(readFileSync(file, 'utf8'), 'model')
  rmSync(file)
  const cut = new Response(new ReadableStream({ start: c => { c.error(new DOMException('aborted', 'TimeoutError')) } }))
  await assert.rejects(fetchModel(room, async () => cut, sha), /could not be downloaded/)
})

test('a call never waits for the voice check to load: everyone is heard until it is ready', async t => {
  const { known, step, woken } = setup(t, false)
  await step('teach', {}, me)
  await known.wake()
  assert.equal(woken(), 0)
  await step('only-me', { on: '1' })
  assert.equal(await known.whose(someone), undefined)
  assert.equal(woken(), 1)
  await known.wake()
  assert.equal(woken(), 2)
})

test('a check that keeps failing is tried three times in a call, then left alone until the next call', async t => {
  const { known, step, woken } = setup(t, false)
  await step('teach', {}, me)
  await step('only-me', { on: '1' })
  await known.wake()
  for (let i = 0; i < 9; i++) assert.equal(await known.whose(someone), undefined)
  assert.equal(woken(), 4)
  await known.wake()
  await known.whose(someone)
  assert.equal(woken(), 6)
})

test('clips heard while the check is off do not use up its tries, so it still starts when turned on in the same call', async t => {
  const { known, step, woken } = setup(t, false)
  await step('teach', {}, me)
  await known.wake()
  for (let i = 0; i < 9; i++) await known.whose(someone)
  assert.equal(woken(), 0)
  await step('only-me', { on: '1' })
  await known.whose(someone)
  assert.equal(woken(), 1)
})

test('clips heard while the check is still loading count as one try', async t => {
  const { known, step, woken, hold } = setup(t, false)
  await step('teach', {}, me)
  await step('only-me', { on: '1' })
  const loaded = hold()
  for (let i = 0; i < 9; i++) await known.whose(someone)
  assert.equal(woken(), 1)
  loaded()
  await new Promise(r => setTimeout(r, 5))
  await known.whose(someone)
  assert.equal(woken(), 2)
})

test('a sound too short to judge is let through', async t => {
  const { known, step } = setup(t)
  await step('teach', {}, me)
  await step('only-me', { on: '1' })
  assert.equal(await known.whose(spoken(9000, 0.24)), undefined)
  for (const seconds of [0.3, 0.36, 0.5]) assert.equal((await known.whose(spoken(9000, seconds)))?.mine, false, `${seconds} seconds`)
})

test('teaching again replaces one voice and keeps the others, and ten others is the most', async t => {
  const { step } = setup(t)
  await step('teach', {}, me)
  for (let i = 0; i < 10; i++) await step('teach', { name: `Guest ${i}` }, someone)
  await assert.rejects(step('teach', { name: 'One more' }, someone), /10 other people/)
  const again = await step('teach', { name: 'Guest 3' }, someone)
  assert.equal('others' in again && again.others.length, 10)
  assert.deepEqual(await step('teach', {}, me), again)
})
