import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spokenPart, averageVoice, readVoiceBook, speechThirds, whoseVoice, type VoiceBook } from '../owner-voice.ts'

const at = (score: number) => [score, Math.sqrt(1 - score * score), 0]
const mine = [1, 0, 0]
const book = (over: Partial<VoiceBook> = {}): VoiceBook => ({ on: true, owner: mine, others: [], ...over })

test('the longer a clip is, the closer it must be to the owner, so a quick stop still works', () => {
  for (const [seconds, line] of [[0.5, 0.2], [0.9, 0.2], [1, 0.25], [1.4, 0.25], [1.5, 0.35], [2.9, 0.35], [3, 0.4], [8, 0.4]] as const) {
    assert.equal(whoseVoice(book(), at(line + 0.01), seconds)?.mine, true, `${seconds} s, just above ${line}`)
    assert.equal(whoseVoice(book(), at(line - 0.01), seconds)?.mine, false, `${seconds} s, just below ${line}`)
  }
})

test('someone who sounds like the owner is told apart once Kage knows them too', () => {
  const alike = [0.7, 0.7141, 0]
  assert.equal(whoseVoice(book(), alike, 4)?.mine, true)
  assert.deepEqual(whoseVoice(book({ others: [{ name: 'Asha', voice: [0.6, 0.8, 0] }] }), alike, 4), { mine: false, score: 0.7, name: 'Asha' })
})

test('no voice is judged while the check is off or the owner has not taught it', () => {
  assert.equal(whoseVoice(book({ on: false }), at(0), 4), undefined)
  assert.equal(whoseVoice({ on: true, others: [] }, at(0), 4), undefined)
})

test('a reading is cut into three parts of speech with the pauses left out, and a short one is refused', () => {
  const loud = new Int16Array(16_000 * 9).fill(3000), still = new Int16Array(16_000 * 4)
  const parts = speechThirds(Int16Array.from([...loud, ...still]))
  assert.equal(parts?.length, 3)
  assert.ok(parts.every(p => p.length > 16_000 * 2.8 && p.every(v => v === 3000)))
  assert.equal(speechThirds(loud.slice(0, 16_000 * 3)), undefined)
})

test('one voice is averaged, and a reading by two people is refused', () => {
  const same = averageVoice([at(0.99), at(0.98), mine])
  assert.ok(same && Math.abs(Math.hypot(...same) - 1) < 1e-9)
  assert.equal(averageVoice([mine, mine, [0, 1, 0]]), undefined)
})

test('a damaged voice file counts as nothing taught, never as someone else', () => {
  for (const bad of ['', '{', '[]', '{"on":true,"owner":["x"]}', '{"on":true,"owner":[]}']) assert.deepEqual(readVoiceBook(bad), { on: false, others: [] })
  assert.deepEqual(readVoiceBook(JSON.stringify(book())), book())
})

test('a score that is not a number judges nobody, so the owner is still heard', () => {
  assert.equal(whoseVoice(book(), [NaN, 0, 0], 4), undefined)
})

test('the other people in a voice file are kept, and only the damaged ones are dropped', () => {
  const asha = { name: 'Asha', voice: [0, 1, 0] }
  assert.deepEqual(readVoiceBook(JSON.stringify(book({ others: [asha, { name: 'Ben', voice: [] }] }))).others, [asha])
})

test('only the part where somebody speaks is judged, and a part that does not fit means the whole clip', () => {
  const clip = Buffer.from([0, 1, 2, 3, 4, 5, 6, 7])
  assert.deepEqual([...spokenPart(clip, '1-3')], [2, 3, 4, 5])
  for (const part of [null, '', '3-3', '3-1', '1-9', 'x-2']) assert.deepEqual(spokenPart(clip, part), clip, String(part))
})
