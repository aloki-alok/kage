import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkHost, sayVoice, voiceFor, type Voice } from '../voice.ts'

const pick = { host: 'box', folder: 'f', speaker: 'aiden' as const, language: 'English' }
const remote: Voice = { async *speak() {}, alive: () => true, close: () => {} }
const near = { warm: async () => {}, say: async () => undefined, close: () => {} }

function setup(wake: () => Promise<Voice>) {
  const notes: string[] = [], quit = new AbortController()
  return { notes, quit, ask: () => voiceFor(pick, { room: '/tmp', near, quit: quit.signal, note: t => { notes.push(t) }, wake }) }
}

test('a computer that cannot be reached does not stop the talk: the Mac speaks, and the next talk tries again', async () => {
  const s = setup(async () => { throw new Error('box is not answering') })
  const voice = await s.ask()
  assert.equal(voice.alive(), false)
  assert.match(s.notes.at(-1)!, /box.*Mac voice/)
})

test('the voice on this Mac speaks, and a computer that gave up leaves it running', async () => {
  const asked: (string | undefined)[] = [], quit = new AbortController().signal, own = { warm: async (l?: string) => { asked.push(`warm ${l}`) }, say: async (text: string, l?: string) => Buffer.from(`${text} ${l}`), close: () => { asked.push('close') } }
  const mac = await voiceFor({ locale: 'hi_IN' }, { room: '/tmp', near: own, quit, note: () => {} })
  const heard: string[] = []
  for await (const c of mac.speak('namaste', quit, { locale: 'hi_IN' })) heard.push(c.toString())
  assert.deepEqual(heard, ['namaste hi_IN'])
  const gone = await voiceFor(pick, { room: '/tmp', near: own, quit, note: () => {}, wake: async () => { throw new Error('off') } })
  gone.close()
  assert.deepEqual(asked, ['warm hi_IN'])
  mac.close()
  assert.deepEqual(asked, ['warm hi_IN', 'close'])
})

test('a computer that answers is the voice', async () => {
  const s = setup(async () => remote)
  assert.equal(await s.ask(), remote)
})

test('a computer says it answered before its voice has loaded', async () => {
  const bin = mkdtempSync(join(tmpdir(), 'kage-ssh-')), path = process.env.PATH, quit = new AbortController(), told = join(bin, 'answered')
  writeFileSync(join(bin, 'scp'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  writeFileSync(join(bin, 'ssh'), '#!/bin/sh\nfor i in 1 2 3 4 5 6 7 8 9 10; do [ -f "${0%/*}/answered" ] && echo VOICE READY && exec cat; sleep 0.1; done\n', { mode: 0o755 })
  process.env.PATH = `${bin}:${path}`
  try {
    const voice = await voiceFor(pick, { room: bin, near, quit: quit.signal, note: () => {}, answered: () => { writeFileSync(told, '') } })
    assert.ok(existsSync(told))
    assert.equal(voice.alive(), true)
    voice.close()
  } finally { quit.abort(); process.env.PATH = path; rmSync(bin, { recursive: true, force: true }) }
})

test('closing while the computer wakes starts no voice', async () => {
  const s = setup(async () => { s.quit.abort(); throw new Error('stopped') })
  await assert.rejects(s.ask(), /stopped/)
})

test('a check says whether the computer is ready, has no voice, or cannot be reached', async () => {
  const fails = (code: number | null) => async () => { throw Object.assign(new Error('x'), { code }) }
  const asked: string[] = []
  assert.deepEqual(await checkHost('box', 'f', async (host, command) => { asked.push(host, command) }), { ready: true })
  assert.deepEqual(asked, ['box', 'test -x f/start'])
  assert.match((await checkHost('box', 'f', fails(1))).why!, /not installed in f/)
  assert.match((await checkHost('box', 'f', fails(255))).why!, /cannot sign in to box/)
  assert.match((await checkHost('box', 'f', fails(null))).why!, /in time/)
})

test('the Mac speaks another language with a voice made for it, and keeps its own voice for English', () => {
  const list = 'Aman (English (India)) en_IN    # Hello!\nEddy (German (Germany)) de_DE    # Hallo!\nAnna                de_DE    # Hallo!\nLekha (Hindi (India)) hi_IN    # नमस्ते\nThomas              fr_FR    # Bonjour!\nAmelie              fr_CA    # Bonjour!\n'
  assert.equal(sayVoice(list, 'hi_IN'), 'Lekha (Hindi (India))')
  assert.equal(sayVoice(list, 'de_DE'), 'Anna')
  assert.equal(sayVoice(list, 'fr_CA'), 'Amelie')
  assert.equal(sayVoice(list, 'en_IN'), undefined)
  assert.equal(sayVoice(list, 'ta_IN'), undefined)
})
