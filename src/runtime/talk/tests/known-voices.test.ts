import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { knownVoices } from '../known-voices.ts'
import { fetchModel } from '../voice-model.ts'

function setup(t: TestContext) {
  const room = mkdtempSync(join(tmpdir(), 'kage-voices-'))
  t.after(() => rmSync(room, { recursive: true, force: true }))
  const known = knownVoices(room, { ready: async () => {}, close: () => {}, voiceOf: async pcm => pcm[0]! > 5000 ? [0, 1, 0] : [1, 0, 0] })
  const step = (name: Parameters<typeof known.step>[0], params = {}, clip = Buffer.alloc(0)) => known.step(name, new URLSearchParams(params), clip)
  return { room, known, step }
}
const spoken = (level: number, seconds = 9) => Buffer.from(new Int16Array(16_000 * seconds).fill(level).buffer)
const me = spoken(3000), sister = spoken(9000)

test('a taught voice changes nothing until the owner turns the check on, and turning it off keeps the voice', async t => {
  const { known, step } = setup(t)
  assert.deepEqual(await step('voices'), { on: false, taught: false, others: [] })
  assert.deepEqual(await step('teach', {}, me), { on: false, taught: true, others: [] })
  assert.equal(await known.whose(sister), undefined)
  assert.deepEqual(await step('only-me', { on: '1' }), { on: true, taught: true, others: [] })
  assert.equal((await known.whose(sister))?.mine, false)
  assert.equal((await known.whose(me))?.mine, true)
  assert.deepEqual(await step('only-me', { on: '0' }), { on: false, taught: true, others: [] })
})

test('the check cannot be turned on, and nobody else can be added, before the owner is known', async t => {
  const { step } = setup(t)
  await assert.rejects(step('only-me', { on: '1' }), /Teach Kage your voice first/)
  await assert.rejects(step('teach', { name: 'Asha' }, sister), /your own voice first/)
})

test('another person is named when they speak, and can be removed alone', async t => {
  const { step } = setup(t)
  await step('teach', {}, me)
  assert.deepEqual(await step('teach', { name: 'Asha' }, sister), { on: false, taught: true, others: ['Asha'] })
  assert.deepEqual(await step('whose', {}, sister), { whose: { mine: false, score: 0, name: 'Asha' } })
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

test('a damaged download is refused, a good one is kept, and it is fetched once', async t => {
  const { room } = setup(t), sha = createHash('sha256').update('model').digest('hex')
  await assert.rejects(fetchModel(room, async () => new Response('half'), sha), /damaged/)
  assert.deepEqual(readdirSync(room), [])
  const file = await fetchModel(room, async () => new Response('model'), sha)
  assert.equal(await fetchModel(room, async () => { throw new Error('asked again') }, sha), file)
  writeFileSync(file, 'x')
})
