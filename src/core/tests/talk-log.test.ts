import { test } from 'node:test'
import assert from 'node:assert/strict'
import { talkTimes } from '../talk-log.ts'

const at = (s: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, s)).toISOString()

test('the times say how long they waited for sound and for a result', () => {
  const t = talkTimes([
    { at: at(0), what: 'clip' }, { at: at(1), what: 'heard' }, { at: at(3), what: 'sound' }, { at: at(3), what: 'task', task: 'Open YouTube' },
    { at: at(12), what: 'news', progress: ['Finished: Open YouTube'] }, { at: at(52), what: 'news', texts: ['It is open.'] },
  ])
  assert.deepEqual(t, { firstSound: [3_000], results: [{ task: 'Open YouTube', firstWord: 9_000, answer: 49_000 }], silent: 0 })
})

test('a task nobody answered and a sound that never played both show', () => {
  const t = talkTimes([{ at: at(0), what: 'task', task: 'Read my mail' }, { at: at(5), what: 'silent' }])
  assert.deepEqual(t, { firstSound: [], results: [{ task: 'Read my mail' }], silent: 1 })
})

test('a hum is not a turn that waited for sound', () => {
  assert.deepEqual(talkTimes([{ at: at(0), what: 'clip' }, { at: at(1), what: 'heard', heard: '' }, { at: at(40), what: 'sound' }]).firstSound, [])
})
