import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quietLine } from '../chat-quiet.ts';

const nothing = { full: [], done: [], lost: [] };
const chat = { loaded: true, items: 0, cards: nothing, sending: false, text: 'No messages yet.' };

test('an empty chat with nothing waiting says so', () => {
  assert.equal(quietLine(chat), 'No messages yet.');
});

test('a chat that is loading, has messages, shows a card or is sending stays silent', () => {
  assert.equal(quietLine({ ...chat, loaded: false }), undefined);
  assert.equal(quietLine({ ...chat, items: 1 }), undefined);
  assert.equal(quietLine({ ...chat, sending: true }), undefined);
  for (const slot of ['full', 'done', 'lost']) assert.equal(quietLine({ ...chat, cards: { ...nothing, [slot]: [1] } }), undefined, slot);
});
