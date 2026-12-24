import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pollDelay } from '../chat-poll.ts'

test('the chat asks the hub every second while it answers', () => {
  assert.equal(pollDelay(0, false), 1_000)
})

test('each failed ask in a row doubles the wait, up to 30 seconds', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 12].map(n => pollDelay(n, false)), [2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000])
})

test('a chat in a hidden window asks every 30 seconds, not every second', () => {
  assert.equal(pollDelay(0, true), 30_000)
  assert.equal(pollDelay(2, true), 30_000)
})

test('a chat never reads the log of the chat that was open before it', async () => {
  const { forChat } = await import('../chat-poll.ts');
  const held = { of: 'side', log: 'entries of the side chat' };
  assert.equal(forChat(held, 'side').log, 'entries of the side chat');
  assert.equal(forChat(held, 'main').log, undefined);
});
