import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { quickVoice } from '../quick-voice.ts'

const SECOND = 48_000
const sound = (name: string, seconds = 0) => Buffer.concat([Buffer.from(name), Buffer.alloc(seconds * SECOND)])

function setup({ goodMs = 0, good = true, seconds = 0, headStartMs = 60, backupMs = 0 } = {}) {
  const s = { goodMs, good, spare: [] as number[], backups: 0, stopped: 0 }
  const speak = quickVoice({
    good: async (_text, _locale, spareMs) => { s.spare.push(spareMs); await sleep(s.goodMs); return s.good ? sound('good', seconds) : undefined },
    backup: async (_text, signal) => { s.backups++; signal.addEventListener('abort', () => { s.stopped++ }); await sleep(backupMs, undefined, { signal }); return sound('backup') },
    headStartMs,
  })
  const hear = async (text = 'hi', signal = new AbortController().signal) => { const heard: string[] = []; for await (const c of speak(text, signal, 'en')) heard.push(c.toString('latin1').replaceAll('\0', '')); return heard }
  return { s, hear }
}

test('a good voice that is quick never starts the backup', async () => {
  const { s, hear } = setup()
  assert.deepEqual(await hear(), ['good'])
  await sleep(90)
  assert.equal(s.backups, 0)
})

test('the backup is made while the good voice is still working, so it speaks the moment the good one gives up', async () => {
  const { s, hear } = setup({ goodMs: 400, good: false, headStartMs: 50, backupMs: 250 }), began = performance.now()
  assert.deepEqual(await hear(), ['backup'])
  assert.ok(performance.now() - began < 550)
  assert.equal(s.backups, 1)
})

test('a good voice that wins late stops the backup', async () => {
  const { s, hear } = setup({ goodMs: 150, headStartMs: 20, backupMs: 5_000 })
  assert.deepEqual(await hear(), ['good'])
  assert.deepEqual([s.backups, s.stopped], [1, 1])
})

test('with no good voice the backup starts at once', async () => {
  const { hear } = setup({ good: false, headStartMs: 5_000 }), began = performance.now()
  assert.deepEqual(await hear(), ['backup'])
  assert.ok(performance.now() - began < 1_000)
})

test('words that still play give the next ones more time, and a new reply starts from nothing', async () => {
  const { s, hear } = setup({ seconds: 3 }), reply = new AbortController().signal
  await hear('one', reply)
  await hear('two', reply)
  await hear('three', reply)
  await hear('other')
  assert.equal(s.spare[0], 0)
  assert.ok(s.spare[1]! > 2_500 && s.spare[1]! <= 3_000, String(s.spare))
  assert.ok(s.spare[2]! > 5_000 && s.spare[2]! <= 6_000, String(s.spare))
  assert.equal(s.spare[3], 0)
})

test('a caller who cuts in hears nothing more', async () => {
  const { s, hear } = setup(), cut = new AbortController()
  cut.abort()
  assert.deepEqual(await hear('hi', cut.signal), [])
  assert.deepEqual(s.spare, [])
})
