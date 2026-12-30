import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatNotice, firstTrouble, listShows, withAnswer, withTrouble } from '../list-trouble.ts';
import type { Health } from '../health.ts';

const NOW = new Date(2026, 0, 5, 14, 0).getTime();
const ready = (pausedUntil?: number): Health => ({ kind: 'ready', connectors: [], runner: { state: 'unknown' }, ...(pausedUntil && { pausedUntil }) });

test('one failing list stays in trouble while the other lists keep answering', () => {
  const failing = withAnswer(withTrouble({}, 'Jobs could not load', 'jobs'), 'threads');
  assert.equal(firstTrouble(failing), 'Jobs could not load');
  assert.equal(firstTrouble(withAnswer(failing, 'jobs')), undefined);
});

test('any answer proves the lost connection is back', () => {
  assert.equal(firstTrouble(withAnswer(withTrouble({}, 'The live connection to Kage closed'), 'threads')), undefined);
});

test('the chat list shows chats it has, says why when it has none, and loads only while nothing is wrong', () => {
  assert.equal(listShows({ complete: false, heard: false, problem: undefined }), 'loading');
  assert.equal(listShows({ complete: false, heard: true, problem: undefined }), 'loading');
  assert.equal(listShows({ complete: false, heard: false, problem: 'x' }), 'failed');
  assert.equal(listShows({ complete: false, heard: true, problem: 'x' }), 'ready');
  assert.equal(listShows({ complete: true, heard: true, problem: 'x' }), 'ready');
});

test('a chat says until when Claude is paused, with the day when that is not today', () => {
  const today = chatNotice({ health: ready(new Date(2026, 0, 5, 16, 30).getTime()), trouble: undefined, now: NOW, name: 'Kage' });
  assert.match(today ?? '', /limit until 16:30\. Kage picks up waiting work then\. Send anything new after that/);
  const later = chatNotice({ health: ready(new Date(2026, 0, 7, 9, 5).getTime()), trouble: undefined, now: NOW, name: 'Kage' });
  assert.match(later ?? '', /until Wed 09:05/);
});

test('a pause that has passed, and a healthy Kage, say nothing', () => {
  assert.equal(chatNotice({ health: ready(NOW - 1), trouble: undefined, now: NOW, name: 'Kage' }), undefined);
  assert.equal(chatNotice({ health: ready(), trouble: undefined, now: NOW, name: 'Kage' }), undefined);
});

test('an open chat says when what it shows may be old', () => {
  assert.match(chatNotice({ health: ready(), trouble: 'Kage could not answer', now: NOW, name: 'Kage' }) ?? '', /could not refresh this, so it may be out of date/);
  assert.match(chatNotice({ health: { kind: 'failed', status: 500 }, trouble: undefined, now: NOW, name: 'Kage' }) ?? '', /500/);
});
