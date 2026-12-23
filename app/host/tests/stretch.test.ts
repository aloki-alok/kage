import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stretcher } from '../stretch.ts'

const RATE = 24_000
const tone = (hz: number, seconds: number) => Float32Array.from({ length: RATE * seconds }, (_, i) => Math.sin(2 * Math.PI * hz * i / RATE) * 0.5)
function through(sound: Float32Array, pace: number, chunk: number) {
  const s = stretcher(() => pace), out: number[] = []
  for (let at = 0; at < sound.length; at += chunk) out.push(...s.push(sound.slice(at, at + chunk)))
  return [...out, ...s.rest()]
}
const pitch = (sound: number[]) => sound.filter((v, i) => i > 0 && v >= 0 && sound[i - 1]! < 0).length / (sound.length / RATE)

test('faster speech is shorter and slower speech is longer, at the same pitch', () => {
  for (const pace of [0.8, 1.2, 1.5]) {
    const out = through(tone(220, 2), pace, 7_680)
    assert.ok(Math.abs(out.length / RATE - 2 / pace) < 0.05, `${pace}x lasted ${out.length / RATE}s`)
    assert.ok(Math.abs(pitch(out) - 220) < 5, `${pace}x sounded at ${pitch(out)} Hz`)
  }
})

test('normal speed plays every sample as it was made', () => {
  const sound = tone(180, 1), out = through(sound, 1, 5_000)
  assert.equal(out.length, sound.length)
  assert.ok(out.every((v, i) => Math.abs(v - sound[i]!) < 1e-6))
})

test('the size of the pieces that arrive does not change what is heard', () => {
  assert.deepEqual(through(tone(200, 1), 1.3, 777), through(tone(200, 1), 1.3, 9_000))
})
