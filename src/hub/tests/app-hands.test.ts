import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appHands } from '../app-hands.ts'

function setup(open = true, refuse?: string) {
  const asked: Record<string, unknown>[] = [], said: unknown[][] = [], kept = new Map<string, unknown>()
  const rows: Record<string, object[]> = { waiting: [{ thread: 'C1:1.1', when: 'w', what: 'Which region?' }], cards: [{ id: 'secret-id', tool: 'Bash', description: 'Run it' }], threads: [{ key: 'C1:1.1', title: 'Billing', spend: 3 }] }
  const hands = appHands({
    ask: async q => { asked.push(q); return refuse ? { refused: refuse } : { text: 'pinned', rows: rows[q.type] } },
    inbox: async (c, quote) => { said.push([c, quote]); return { text: 'Answered.' } },
    tell: (key, text, quote) => { said.push([key, text, quote]); return { ok: true, held: true } }, start: (text, quote) => { said.push([text, quote]); return { ok: true, key: 'mac:m1' } },
    saved: { load: k => kept.get(k), save: (k, v) => { kept.set(k, v) } }, present: () => open, now: () => 5000,
  })
  return { hands, asked, said }
}

test('a chat button goes to the hub the way the app sends it, and a refusal comes back', async () => {
  const t = setup()
  assert.deepEqual(await t.hands.act({ action: 'rename', key: 'C1:1.1', title: 'Billing' }), { text: 'pinned' })
  assert.deepEqual(await t.hands.act({ action: 'run_job', id: 'j1' }), { text: 'pinned' })
  assert.deepEqual(t.asked, [{ type: 'thread', key: 'C1:1.1', action: 'rename', title: 'Billing' }, { type: 'job', id: 'j1', action: 'run' }])
  assert.deepEqual(await setup(true, 'no such chat').hands.act({ action: 'pin', key: 'x' }), { refused: 'no such chat' })
})

test('an answer carries the owner\'s quote, and a held chat says so', async () => {
  const t = setup()
  await t.hands.act({ action: 'answer', key: 'C1:1.1', when: 'w', what: 'Which region?', text: 'Mumbai', quote: 'say Mumbai' })
  assert.deepEqual(t.said, [[{ thread: 'C1:1.1', when: 'w', what: 'Which region?', action: 'answer', text: 'Mumbai' }, 'say Mumbai']])
  assert.match((await t.hands.act({ action: 'message_chat', key: 'a', text: 'b', quote: 'c' }) as { text: string }).text, /^It waits/)
  assert.match((await t.hands.act({ action: 'start_chat', text: 'b', quote: 'c' }) as { text: string }).text, /Chat key: mac:m1/)
})

test('the window gets its order only when it can show it', async () => {
  const t = setup(), shut = setup(false)
  await t.hands.act({ action: 'window', window: { do: 'open', page: 'voice' } })
  assert.deepEqual(t.hands.orders(), [{ do: 'open', page: 'voice', id: 5000, at: 5000 }])
  assert.deepEqual(await t.hands.act({ action: 'window', window: { do: 'open', key: 'nope' } }), { refused: 'no chat has the key nope' })
  assert.ok('refused' in await shut.hands.act({ action: 'window', window: { do: 'open', page: 'voice' } }))
  assert.deepEqual(await shut.hands.act({ action: 'window', window: { do: 'theme', value: 'dark' } }), { text: 'Saved. The app shows it the next time it opens.' })
})

test('the cards it sees never carry the id a permission is answered with', async () => {
  const seen = await setup().hands.look('cards')
  assert.match(seen, /Which region/)
  assert.doesNotMatch(seen, /secret-id/)
  assert.doesNotMatch(await setup().hands.look('chats'), /spend/)
})
