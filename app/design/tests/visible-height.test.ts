import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitOf } from '../visible-height.ts';

test('the keyboard shrinks the app, and the page is put back to the top', () => {
  assert.deepEqual(fitOf({ height: 480, scale: 1 }, 844), { height: 480, toTop: true });
  assert.deepEqual(fitOf({ height: 844, scale: 1 }, 844), { height: 844, toTop: false });
});

test('a pinch zoom is not the keyboard: the app keeps its height and the finger keeps its place', () => {
  assert.deepEqual(fitOf({ height: 422, scale: 2 }, 844), { height: 844, toTop: false });
  assert.deepEqual(fitOf({ height: 240, scale: 2 }, 844), { height: 480, toTop: false });
});
