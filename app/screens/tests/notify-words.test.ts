import { test } from 'node:test';
import assert from 'node:assert/strict';
import { notifyWords } from '../notify-words.ts';

test('a phone is told about its own notifications, without a computer word', () => {
  for (const status of ['denied', 'quiet', 'unsupported', 'default', 'granted', 'unknown']) {
    for (const test of ['idle', 'sent', 'failed'] as const) assert.doesNotMatch(notifyWords({ status, test, native: false, preview: false, phone: true, who: 'Kage' }), /browser|banner|System Settings|this site/i);
  }
});

test('the computer keeps its own words', () => {
  assert.equal(notifyWords({ status: 'denied', test: 'idle', native: false, preview: false, phone: false, who: 'Kage' }), 'Allow notifications for this site in your browser.');
});

test('each state of the permission has words that say what to do', () => {
  const say = (status: string, test: 'idle' | 'sent', phone: boolean) => notifyWords({ status, test, native: false, preview: false, phone, who: 'Kage' });
  for (const phone of [true, false]) {
    assert.match(say('denied', 'idle', phone), /^Allow notifications/);
    assert.match(say('default', 'idle', phone), /when asked/);
    assert.match(say('granted', 'idle', phone), /Send a test/);
    assert.match(say('granted', 'sent', phone), /test (banner|notification)/);
    assert.match(say('unsupported', 'idle', phone), /(browser|phone) (does not|cannot)/);
  }
});

test('a renamed Kage is called by its own name, on the phone too', () => {
  for (const phone of [true, false]) for (const [status, test] of [['default', 'idle'], ['granted', 'sent']] as const) {
    const said = notifyWords({ status, test, native: false, preview: false, phone, who: 'sol' });
    assert.match(said, /sol/);
    assert.doesNotMatch(said, /Kage/);
  }
});

test('a phone is told if notifications reach it with Kage closed, or only while Kage is open', () => {
  for (const test of ['idle', 'sent'] as const) {
    const say = (closed: boolean) => notifyWords({ status: 'granted', test, native: false, preview: false, phone: true, who: 'Kage', closed });
    assert.match(say(true), /with Kage closed/);
    assert.doesNotMatch(say(true), /only while/);
    assert.match(say(false), /only while Kage is open/);
  }
  assert.doesNotMatch(notifyWords({ status: 'granted', test: 'idle', native: false, preview: false, phone: false, who: 'Kage' }), /only while/);
});

test('a phone is not told that alerts reach it while notifications are off on the computer', () => {
  const said = notifyWords({ status: 'granted', test: 'sent', native: false, preview: false, phone: true, who: 'Kage', closed: true, on: false });
  assert.doesNotMatch(said, /with Kage closed/);
});
