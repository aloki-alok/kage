import { test } from 'node:test'
import assert from 'node:assert/strict'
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

test('with Hindi and English both on, the Mac voice warms up and speaks each sentence in its own language', async () => {
  const asked: string[] = []
  const near = { warm: async (locale?: string) => { asked.push(`warm ${locale}`) }, say: async (_: string, locale: string | undefined) => Buffer.from(`${locale}`), close: () => {} }
  const mac = await voiceFor({ locale: 'mul_IN' }, { room: '/tmp', near, quit: new AbortController().signal, note: () => {} })
  const heard: string[] = []
  for (const text of ['Sure.', 'ठीक है।']) for await (const c of mac.speak(text, new AbortController().signal, { locale: 'mul_IN' })) heard.push(c.toString())
  assert.deepEqual(heard, ['en_IN', 'hi_IN'])
  assert.deepEqual(asked, ['warm en_IN'])
})

test('a computer that answers is the voice', async () => {
  const s = setup(async () => remote)
  assert.equal(await s.ask(), remote)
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

test('the picked Mac voice reaches the program that speaks', async () => {
  const styles: (number | undefined)[] = [], quit = new AbortController().signal
  const mac = await voiceFor({ style: 4 }, { room: '/tmp', near: { ...near, say: async (_text, _locale, _spare, style) => { styles.push(style); return Buffer.from('hi') } }, quit, note: () => {} })
  for await (const _ of mac.speak('hello', quit, { style: 4 })) continue
  assert.deepEqual(styles, [4])
})
