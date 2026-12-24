import { test } from 'node:test'
import assert from 'node:assert/strict'
import { firstWords } from '../ear.ts'

const never = () => new Promise<string>(() => {})

test('a language still downloading says so, then ends the wait with what to do', async () => {
  const notes: string[] = []
  await assert.rejects(firstWords(never(), t => { notes.push(t) }, { slowMs: 1, giveUpMs: 20 }), /try again in a few minutes/)
  assert.match(notes.join(), /Downloading/)
})

test('a download that failed reads as one too, and any other trouble is left as it is', async () => {
  await assert.rejects(firstWords(Promise.reject(new Error('transcription asset unavailable: Network Error')), () => {}), /Check the internet/)
  await assert.rejects(firstWords(Promise.reject(new Error('no such file')), () => {}), /no such file/)
})

test('a language already on this Mac starts with no message', async () => {
  const notes: string[] = []
  assert.equal(await firstWords(Promise.resolve('ok'), t => { notes.push(t) }), 'ok')
  assert.deepEqual(notes, [])
})
