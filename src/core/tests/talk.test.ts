import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AppCard, ChatEntry } from '../app-contract.ts'
import { cutNote, finished, greeting, newsPrompt, onlyHum, pcmIn, spokenParts, talkVoice, wav, type Spoken } from '../talk.ts'

async function partsOf(...deltas: string[]) {
  const got: Spoken[] = []
  for await (const p of spokenParts((async function* () { yield* deltas })())) got.push(p)
  return got
}

test('speech comes out sentence by sentence, however the words are split', async () => {
  assert.deepEqual(await partsOf('Sure. I ca', 'n do that! Right', ' away'), [{ say: 'Sure.' }, { say: 'I can do that!' }, { say: 'Right away' }])
})

test('a task is handed over and never spoken, even when its tag arrives in pieces', async () => {
  assert.deepEqual(await partsOf('On it.', ' <ta', 'sk>Read my mail. List', ' what needs me.</ta', 'sk>'), [{ say: 'On it.' }, { task: 'Read my mail. List what needs me.' }])
  assert.deepEqual(await partsOf('One sec<task>A</task> and <task>B</task>'), [{ say: 'One sec' }, { task: 'A' }, { say: 'and' }, { task: 'B' }])
})

test('an empty task is dropped, and one with no closing tag still counts', async () => {
  assert.deepEqual(await partsOf('Hm. <task> </task>'), [{ say: 'Hm.' }])
  assert.deepEqual(await partsOf('Go. <task>Check the build'), [{ say: 'Go.' }, { task: 'Check the build' }])
})

const asked: ChatEntry = { kind: 'asked', at: 1, text: 'check it' }
const reply = (id: string, text: string): ChatEntry => ({ kind: 'reply', at: 2, id, text })
const result = (of: string, failed = false): ChatEntry => ({ kind: 'result', at: 3, of, text: '', failed, images: 0 })
const note = (text: string): ChatEntry => ({ kind: 'note', at: 2, text })

test('a reply is news once it was delivered, and a refused one never is', () => {
  assert.deepEqual(finished([asked, reply('r1', 'All green.')], true).texts, [])
  assert.deepEqual(finished([asked, reply('r1', 'All green.'), result('r1')], true), { texts: ['All green.'], rest: [result('r1')], told: true })
  assert.deepEqual(finished([asked, reply('r1', 'No.'), result('r1', true)], true).texts, [])
})

test('with no reply, the closing note is the news, but only after the work ends', () => {
  const entries = [asked, note('Looking.'), note('It passed.')]
  assert.deepEqual(finished(entries, true), { texts: [], rest: entries, told: false })
  assert.deepEqual(finished(entries, false), { texts: ['It passed.'], rest: [], told: true })
})

test('a closing note after a spoken reply is not news, until something new is asked', () => {
  assert.deepEqual(finished([note('I replied to you.')], false, true).texts, [])
  assert.deepEqual(finished([asked, note('Second answer.')], false, true).texts, ['Second answer.'])
})

test('the talker hears what was cut off', () => {
  assert.match(cutNote('1', ['One.', 'Two.']), /"Two\."/)
  assert.match(cutNote('early', []), /never heard/)
  assert.equal(cutNote('', ['One.']), '')
  assert.equal(cutNote('9', ['One.']), '')
})

test('the greeting carries the last messages of the chat, and the news carries an open card', () => {
  assert.match(greeting([asked, reply('r', 'done')]), /Them: check it\nYou: done/)
  assert.doesNotMatch(greeting([]), /last messages/)
  const card = { id: 'c', key: 'dm', tool: 'Bash', preview: '', at: 1, always: false, title: 'Delete the branch' } satisfies AppCard
  assert.match(newsPrompt([], [card]), /Delete the branch/)
})

test('a hum is not a turn', () => {
  for (const hum of ['Mm-hmm.', 'uh', 'Hmm...']) assert.equal(onlyHum(hum), true, hum)
  assert.equal(onlyHum('yes'), false)
})

test('sound survives the trip into a wav file and back', () => {
  assert.deepEqual(pcmIn(wav(Buffer.from([1, 2, 3, 4]), 24_000)), Buffer.from([1, 2, 3, 4]))
  assert.equal(pcmIn(Buffer.alloc(20)).length, 0)
})

test('the voice is the Mac unless a host is set and the Mac was not picked', () => {
  assert.deepEqual(talkVoice({}), {})
  assert.deepEqual(talkVoice({ voice: 'aiden' }), {})
  assert.deepEqual(talkVoice({ host: 'box', voice: 'mac' }), {})
  assert.deepEqual(talkVoice({ host: 'box' }), { host: 'box', folder: 'kage-voice', speaker: 'aiden' })
})
