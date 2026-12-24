import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CHUNK, cleaned } from '../clean.ts'

test('sound goes to the cleaner in 10 ms pieces at the loudness it expects, and comes back at a third of the rate', () => {
  const seen: number[] = []
  const out = cleaned(new Float32Array(CHUNK).fill(0.5), piece => { seen.push(piece.length, piece[0] ?? 0); piece.fill(3000); return 1 })
  assert.deepEqual(seen, Array.from({ length: 6 }, () => [480, 16384]).flat())
  assert.equal(out.frame.length, 960)
  assert.ok(out.frame.every(v => v === 3000))
})

test('one voice-like piece among six does not make the chunk a voice', () => {
  const voices = [0, 0, 0.9, 0, 0, 0]
  assert.ok(Math.abs(cleaned(new Float32Array(CHUNK), () => voices.shift() ?? 0).voice - 0.15) < 1e-9)
})

test('without a cleaner the sound passes through and counts as a voice, so a talk still works', () => {
  const out = cleaned(new Float32Array(CHUNK).fill(0.25), undefined)
  assert.equal(out.voice, 1)
  assert.ok(out.frame.every(v => v === 8192))
})

test('a sample over the top is held at the loudest value instead of wrapping round', () => {
  const out = cleaned(new Float32Array(CHUNK), piece => { piece.fill(40_000); return 1 })
  assert.ok(out.frame.every(v => v === 32767))
})
