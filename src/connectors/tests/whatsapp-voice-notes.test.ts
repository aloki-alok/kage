import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { wordsOfNotes } from '../whatsapp-voice-notes.ts'
import type { WahaRow } from '../../core/whatsapp.ts'

const note = (id: string, timestamp: number): WahaRow => ({ id, timestamp, _data: { Message: { audioMessage: { PTT: true, seconds: 5 } } } })
const at = { url: 'http://waha.test.invalid', key: 'test-key', chat: '1@c.us' }

function bridge(media: (id: string) => object) {
  const calls: { url: string; key: unknown }[] = []
  mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, key: (init.headers as Record<string, string>)['X-Api-Key'] })
    const id = /messages\/([^?]+)/.exec(url)?.[1]
    return id ? Response.json({ media: media(id) }) : new Response(`sound of ${url.split('/').at(-1)}`)
  })
  return calls
}

test('the sound is asked from the bridge Kage knows, whatever host the message names', async () => {
  const calls = bridge(id => ({ url: `http://evil.test.invalid/api/files/default/${id}.ogg` }))
  const words = await wordsOfNotes({ ...at, rows: [note('a', 1), note('b', 2)], hearing: { ready: () => true, hear: async ogg => ogg.toString() } })
  assert.deepEqual([...words], [['b', 'sound of b.ogg'], ['a', 'sound of a.ogg']])
  assert.ok(calls.every(c => c.url.startsWith(at.url) && c.key === 'test-key'))
})

test('a path outside the bridge files is never fetched', async () => {
  const calls = bridge(() => ({ url: 'http://localhost:3000/api/sessions/default/me' }))
  const words = await wordsOfNotes({ ...at, rows: [note('a', 1)], hearing: { ready: () => true, hear: async () => 'x' } })
  assert.equal(words.size, 0)
  assert.equal(calls.length, 1)
})

test('one note that fails leaves the others, and a hearing that is not ready asks for no sound', async () => {
  const calls = bridge(id => ({ url: `http://localhost:3000/api/files/default/${id}.ogg` }))
  const hear = async (ogg: Buffer) => { if (ogg.includes('b.ogg')) throw new Error('bad sound'); return 'fine' }
  assert.deepEqual([...await wordsOfNotes({ ...at, rows: [note('a', 1), note('b', 2)], hearing: { ready: () => true, hear } })], [['a', 'fine']])
  calls.length = 0
  assert.equal((await wordsOfNotes({ ...at, rows: [note('a', 1)], hearing: { ready: () => false, hear } })).size, 0)
  assert.equal(calls.length, 0)
})

test('hearing stops starting new notes when its time is up, so a task never waits long', async () => {
  bridge(id => ({ url: `http://localhost:3000/api/files/default/${id}.ogg` }))
  let now = 0
  const hearing = { ready: () => true, hear: async () => { now += 20_000; return 'slow' } }
  assert.equal((await wordsOfNotes({ ...at, rows: [note('a', 1), note('b', 2), note('c', 3)], hearing, clock: () => now })).size, 1)
})
