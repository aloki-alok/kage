import { test } from 'node:test';
import assert from 'node:assert/strict';
import { notifyWords } from '../notify-words.ts';

test('a phone is told about its own notifications, without a computer word', () => {
  for (const status of ['denied', 'quiet', 'unsupported', 'default', 'granted', 'unknown']) {
    for (const test of ['idle', 'sent', 'failed'] as const) assert.doesNotMatch(notifyWords({ status, test, native: false, preview: false, phone: true }), /browser|banner|System Settings|this site/i);
  }
});

test('the computer keeps its own words', () => {
  assert.equal(notifyWords({ status: 'denied', test: 'idle', native: false, preview: false, phone: false }), 'Allow notifications for this site in your browser.');
});
