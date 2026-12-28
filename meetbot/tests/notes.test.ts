import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sendNotes } from '../notes.ts'

const answers = (...list: (number | Error)[]) => {
  const waits: number[] = []
  let asked = 0
  const post = async () => { const a = list[Math.min(asked++, list.length - 1)]!; if (a instanceof Error) throw a; return a }
  return { waits, asked: () => asked, send: () => sendNotes(post, async ms => { waits.push(ms) }) }
}

test('notes the hub cannot take now, or cannot be reached for, are sent again until it takes them', async () => {
  const t = answers(503, new Error('fetch failed'), 503, 202)
  await t.send()
  assert.deepEqual([t.asked(), t.waits.length], [4, 3])
})

test('notes the hub refuses, or fails on after it may have posted, are not sent again', async () => {
  for (const status of [400, 500]) {
    const t = answers(status)
    await assert.rejects(t.send(), new RegExp(String(status)))
    assert.equal(t.asked(), 1)
  }
})

test('the bot keeps trying for longer than the hourly limit lasts, then gives up', async () => {
  const t = answers(503)
  await assert.rejects(t.send(), /503/)
  const waited = t.waits.reduce((a, b) => a + b, 0)
  assert.ok(waited > 3_600_000 && waited < 3 * 3_600_000)
})
