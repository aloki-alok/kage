import { test } from 'node:test'
import assert from 'node:assert/strict'
import { earKeeper } from '../ears.ts'

function setup() {
  const made: { language: string | undefined; dead: boolean; ready: () => void }[] = []
  const ears = earKeeper((language, quit) => new Promise((done, fail) => {
    const one = { language, dead: false, ready: () => done({ hear: async () => '', alive: () => !one.dead, close: () => { one.dead = true } }) }
    quit.addEventListener('abort', () => { one.dead = true; fail(new Error('stopped')) })
    made.push(one)
  }))
  return { ears, made }
}
const silent = () => undefined

test('hanging up keeps the speech reader for the next call', async () => {
  const { ears, made } = setup(), call = new AbortController(), first = ears.open('en_IN', silent, call.signal)
  made[0]!.ready()
  await first
  call.abort()
  assert.equal(made[0]!.dead, false)
  await ears.open('en_IN', silent, new AbortController().signal)
  assert.equal(made.length, 1)
})

test('hanging up while the reader starts ends the wait, and the next call uses that same reader', async () => {
  const { ears, made } = setup(), call = new AbortController(), first = ears.open('en_IN', silent, call.signal)
  call.abort()
  await assert.rejects(first, /ended first/)
  const next = ears.open('en_IN', silent, new AbortController().signal)
  made[0]!.ready()
  assert.equal((await next).alive(), true)
  assert.equal(made.length, 1)
})

test('another language or a dead reader starts a new one, and closing stops one that is still starting', async () => {
  const { ears, made } = setup(), { signal } = new AbortController(), first = ears.open('en_IN', silent, signal)
  made[0]!.ready()
  await first
  const hindi = ears.open('hi_IN', silent, signal)
  await new Promise(r => setImmediate(r))
  made[1]!.ready()
  await hindi
  assert.deepEqual(made.map(m => [m.language, m.dead]), [['en_IN', true], ['hi_IN', false]])
  made[1]!.dead = true
  const again = ears.open('hi_IN', silent, signal)
  await new Promise(r => setImmediate(r))
  assert.equal(made.length, 3)
  ears.close()
  await assert.rejects(again, /stopped/)
  assert.equal(made[2]!.dead, true)
})
