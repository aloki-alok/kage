import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackLayers } from '../stack-layers.ts';

const order = (how: 'push' | 'pop' | 'none', left?: string) => stackLayers('now', left, how).map(l => `${l.page}:${l.role}`);

test('a pushed page comes in over the page it covers', () => {
  assert.deepEqual(order('push', 'before'), ['before:under', 'now:enter']);
});

test('going back shows the page below and takes the old one off the top of it', () => {
  assert.deepEqual(order('pop', 'before'), ['now:back', 'before:leaving']);
});

test('a move with no animation, or nothing left behind, shows one page', () => {
  assert.deepEqual(order('none', 'before'), ['now:top']);
  assert.deepEqual(order('push'), ['now:top']);
});
