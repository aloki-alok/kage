import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkHost, voiceFor, type Voice } from '../voice.ts'

const pick = { host: 'box', folder: 'f', speaker: 'aiden' as const }
const remote: Voice = { async *speak() {}, alive: () => true, close: () => {} }

function setup(wake: () => Promise<Voice>) {
  const notes: string[] = [], quit = new AbortController()
  return { notes, quit, ask: () => voiceFor(pick, { room: '/tmp', quit: quit.signal, note: t => { notes.push(t) }, wake }) }
}

test('a computer that cannot be reached does not stop the talk: the Mac speaks, and the next talk tries again', async () => {
  const s = setup(async () => { throw new Error('box is not answering') })
  const voice = await s.ask()
  assert.equal(voice.alive(), false)
  assert.match(s.notes.at(-1)!, /box.*Mac voice/)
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
