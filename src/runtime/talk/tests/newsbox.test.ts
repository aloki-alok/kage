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
