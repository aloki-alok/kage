import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { News } from '../desk.ts'
import { newsBox } from '../newsbox.ts'

const quiet = new AbortController().signal

test('a result that joins a word on progress replaces it, and is told again when it was not heard', async () => {
  const got: (News | undefined)[] = [{ texts: [], cards: [], progress: ['Finished: a'] }]
  const box = newsBox(async () => got.shift())
  await box.arrived(quiet, 1)
  box.add('Slack is open.')
  assert.deepEqual({ ...box.take(), moved: undefined }, { texts: ['Slack is open.'], cards: [], moved: undefined, progress: undefined })
  box.ownerSpoke({ heardNone: true })
  assert.equal(await box.arrived(quiet, 1), true)
  assert.deepEqual(box.take()?.texts, ['Slack is open.'])
})

test('a word on progress that was not heard is old, so it is not told again', async () => {
  const got: (News | undefined)[] = [{ texts: [], cards: [], progress: ['Finished: a'] }]
  const box = newsBox(async () => got.shift())
  await box.arrived(quiet, 1)
  box.take()
  box.ownerSpoke({ heardNone: true })
  assert.equal(await box.arrived(quiet, 1), false)
})

test('a word on progress that joins a result already waiting is dropped', async () => {
  let give = (_: News) => {}
  const box = newsBox(() => new Promise(r => { give = r }))
  const waiting = box.arrived(quiet, 1_000)
  box.add('Slack is open.')
  give({ texts: [], cards: [], progress: ['Finished: a'] })
  await waiting
  assert.equal(box.take()?.progress, undefined)
})

test('a word on progress that waited until the owner spoke is old by then, and a result that waited is not', async () => {
  const got: (News | undefined)[] = [{ texts: [], cards: [], progress: ['Running now: a'] }, { texts: ['It is open.'], cards: [] }]
  const box = newsBox(async () => got.shift())
  await box.arrived(quiet, 1)
  box.ownerSpoke({ heardNone: false })
  assert.equal(box.take(), undefined)
  await box.arrived(quiet, 1)
  box.ownerSpoke({ heardNone: false })
  assert.deepEqual(box.take()?.texts, ['It is open.'])
})
