import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { WebClient } from '@slack/web-api'
import { slackDirectory } from '../directory.ts'

const PAGE = 200
function thread(count: number, failFrom = Infinity) {
  const all = Array.from({ length: count }, (_, i) => ({ user: 'U0TEST1', ts: `${i + 1}.000`, text: `message ${i + 1}.` }))
  let calls = 0
  const replies = async ({ cursor }: { cursor?: string }) => {
    calls++
    const from = Number(cursor ?? 0)
    if (from >= failFrom) throw new Error('ratelimited')
    return { messages: all.slice(from, from + PAGE), response_metadata: { next_cursor: from + PAGE < count ? String(from + PAGE) : '' } }
  }
  const user = { conversations: { replies }, users: { info: async () => ({ user: { real_name: 'Sam' } }) } } as unknown as WebClient
  const dir = slackDirectory(user, { owner: 'U0OWNER', bot: 'U0BOT', botDm: 'DB' } as Parameters<typeof slackDirectory>[1], 'Kage')
  const ask = { channel: 'C0TEST1', ts: `${count}.000`, thread_ts: '1.000' } as Parameters<typeof dir.contextOf>[0]
  return { read: (required = false) => dir.contextOf(ask, required), calls: () => calls }
}

test('a long thread is read to its end: the first message and the newest ones are kept, and the gap is named', async () => {
  const t = thread(450), { text } = await t.read()
  assert.equal(t.calls(), 3)
  assert.match(text, /message 1\./)
  assert.match(text, /message 449\./)
  assert.doesNotMatch(text, /message 100\./)
  assert.match(text, /250 messages between the first one and the next are left out/)
})

test('a short thread takes one call and leaves nothing out', async () => {
  const t = thread(5), { text } = await t.read()
  assert.equal(t.calls(), 1)
  assert.match(text, /message 1\.[\s\S]*message 4\./)
  assert.doesNotMatch(text, /left out/)
})

test('a page that fails says the newest messages are missing, and a reader that needs them all is refused', async () => {
  assert.match((await thread(450, 200).read()).text, /newest messages of this thread could not be read/)
  await assert.rejects(thread(450, 200).read(true), /unavailable/)
})
