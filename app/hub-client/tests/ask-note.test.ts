import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askNote } from '../ask-note.ts';

test('Slack is named only when it is connected', () => {
  assert.equal(askNote('app', true, 'Kage'), 'Asks arrive as notifications. If the app is closed, they go to Slack.');
  assert.equal(askNote('app', false, 'Kage'), 'Asks arrive as notifications. If the app is closed, they wait here until you open it.');
  assert.equal(askNote('app', undefined, 'Kage'), 'Asks arrive as notifications.');
  assert.equal(askNote('slack', false, 'Kage'), 'Slack is not connected, so asks wait in this app.');
  assert.equal(askNote('slack', true, 'Rex'), 'Asks arrive in your direct message with Rex. This app still shows every ask.');
});
