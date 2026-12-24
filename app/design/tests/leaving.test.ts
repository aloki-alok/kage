import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gone, keepLeaving, type Held } from '../leaving.ts';

const cards = (...ids: string[]) => ids.map(id => ({ id }));
const view = (held: readonly Held<{ id: string }>[]) => held.map(h => (h.leaving ? `-${h.item.id}` : h.item.id));
const start = keepLeaving([], cards('a', 'b', 'c'));

test('an answered card stays in its place while it folds, then goes', () => {
  const after = keepLeaving(start, cards('a', 'c'));
  assert.deepEqual(view(after), ['a', '-b', 'c']);
  assert.deepEqual(view(keepLeaving(after, cards('a', 'c'))), ['a', '-b', 'c']);
  assert.deepEqual(view(gone(after, 'b')), ['a', 'c']);
});

test('the first and the only card fold where they were, and new ones arrive around them', () => {
  assert.deepEqual(view(keepLeaving(start, cards('b', 'c', 'd'))), ['-a', 'b', 'c', 'd']);
  assert.deepEqual(view(keepLeaving(keepLeaving([], cards('a')), [])), ['-a']);
});

test('a card that comes back stops leaving, and finishing a fold never drops a card that is here', () => {
  const back = keepLeaving(keepLeaving(start, cards('a', 'c')), cards('a', 'b', 'c'));
  assert.deepEqual(view(back), ['a', 'b', 'c']);
  assert.deepEqual(view(gone(back, 'b')), ['a', 'b', 'c']);
});
