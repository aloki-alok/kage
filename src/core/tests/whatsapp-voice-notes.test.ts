import { test } from 'node:test'
import assert from 'node:assert/strict'
import { historyLines, notesToHear, type WahaRow } from '../whatsapp.ts'

const note = (id: string, timestamp: number, audio: { seconds?: number; PTT?: boolean } = {}): WahaRow => ({ id, timestamp, fromMe: false, _data: { Message: { audioMessage: { PTT: true, seconds: 9, ...audio } } } })

test('a voice note shows its words as a guess, and one with no words keeps its label', () => {
  const lines = historyLines([note('a', 1), note('b', 2)], new Map([['a', 'कल meeting रख लो']]))
  assert.deepEqual(lines.map(l => l.text), ['[voice note, 0:09, words guessed by a speech model] कल meeting रख लो', '[voice note, 0:09]'])
})

test('only the five newest voice notes are heard, and never a song or a note over five minutes', () => {
  const rows = [1, 2, 3, 4, 5, 6, 7].map(at => note(`n${at}`, at))
  assert.deepEqual(notesToHear(rows), ['n7', 'n6', 'n5', 'n4', 'n3'])
  assert.deepEqual(notesToHear([note('song', 1, { PTT: false }), note('long', 2, { seconds: 301 }), { id: 'text', body: 'hi' }]), [])
})
