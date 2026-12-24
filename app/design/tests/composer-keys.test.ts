import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendsOnEnter } from '../composer-keys.ts';

const press = (key: string, more: { shiftKey?: boolean; composing?: boolean } = {}) => ({ key, shiftKey: false, composing: false, ...more });

test('Enter sends with a keyboard and a mouse', () => {
  assert.equal(sendsOnEnter(press('Enter'), false), true);
});

test('on a touch screen Return makes a new line', () => {
  assert.equal(sendsOnEnter(press('Enter'), true), false);
});

test('Shift+Enter, a half-typed character and other keys never send', () => {
  assert.equal(sendsOnEnter(press('Enter', { shiftKey: true }), false), false);
  assert.equal(sendsOnEnter(press('Enter', { composing: true }), false), false);
  assert.equal(sendsOnEnter(press('a'), false), false);
});
