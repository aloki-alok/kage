import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ChatCursor } from '../../../src/core/app-contract.ts';
import { chatPage } from '../../../src/runtime/chat-page.ts';
import type { ChatLog } from '../../hub-client/chat.ts';
import { readOn } from '../chat-poll.ts';
import { createOutbox, placeIn, sentBefore, stillWaiting } from '../outbox.ts';

const line = (at: number, text: string) => `${JSON.stringify({ type: 'user', timestamp: new Date(at).toISOString(), message: { content: text } })}\n`;
const step = (size: number) => `${JSON.stringify({ type: 'api-request-blob', body: 'x'.repeat(size) })}\n`;

function busyChat() {
  const file = join(mkdtempSync(join(tmpdir(), 'kage-reopened-')), 's1.jsonl');
  writeFileSync(file, line(1000, 'do the big job'));
  const box = createOutbox({ most: 1, upload: async () => ({ why: 'no files here' }), act: async () => ({ ok: true }), load: () => undefined, save: () => {} });
  const page = async (at?: ChatCursor) => ({ kind: 'page' as const, page: { session: 's1', ...chatPage(file, at && 'after' in at ? at.after : undefined, text => text) } });
  const asksIn = (log: ChatLog) => log.entries.flatMap(e => (e.kind === 'asked' ? [{ at: e.at, text: e.text }] : []));
  async function open() {
    const read = await readOn({ log: undefined, page, sentBefore: opened => sentBefore(box.of('a'), opened) });
    if (read.kind !== 'page') assert.fail(`the chat did not open: ${read.kind}`);
    return read.page;
  }
  async function send(text: string) {
    const log = await open(), asks = asksIn(log);
    box.write('a', text);
    await box.send('a', { asks, asked: placeIn(log.entries, asks), session: log.session, next: log.next });
  }
  async function waitingOnOpen() {
    const log = await open();
    return stillWaiting(box.of('a'), { session: log.session, asks: asksIn(log) }).map(sent => sent.text);
  }
  return { send, waitingOnOpen, write: (text: string) => appendFileSync(file, text) };
}

test('a message Kage read long ago does not wait again when the chat is opened after a lot more work', async () => {
  const chat = busyChat();
  await chat.send('one more thing');
  assert.deepEqual(await chat.waitingOnOpen(), ['one more thing']);
  chat.write(line(2000, 'one more thing') + step(1_200_000) + step(10));
  assert.deepEqual(await chat.waitingOnOpen(), []);
});

test('a message Kage has not read still waits when the chat is opened after a lot more work', async () => {
  const chat = busyChat();
  await chat.send('one more thing');
  chat.write(step(1_200_000) + step(10));
  assert.deepEqual(await chat.waitingOnOpen(), ['one more thing']);
});

test('two unread messages both still wait when the chat is opened after a lot more work, and the read one leaves', async () => {
  const chat = busyChat();
  await chat.send('one');
  chat.write(step(10));
  await chat.send('two');
  chat.write(step(1_200_000) + step(10));
  assert.deepEqual(await chat.waitingOnOpen(), ['one', 'two']);
  chat.write(line(2000, 'one') + step(1_200_000) + step(10));
  assert.deepEqual(await chat.waitingOnOpen(), ['two']);
});
