import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AppCard } from '../../../src/core/app-contract.ts';
import { decisionQueue, nextAfter, pick, stillListed } from '../decisions.ts';
import type { SideRow } from '../sidebar.ts';

const ask = (key: string, title: string): SideRow => ({ kind: 'needs', key, title, mark: 'needs', meta: '1h', opens: [key] });
const card = (id: string, at: number): AppCard => ({ id, key: 'C0TEST9:9.9', tool: 'Bash', preview: 'ls', at, always: false });

test('approval cards come first, oldest first, then asks in the order the sidebar lists them, and an answered one drops out', () => {
  const sidebarOrder = [ask('C0TEST3:3.3', 'Newest?'), ask('C0TEST2:2.2', 'Middle?'), ask('C0TEST1:1.1', 'Oldest?')];
  const queue = decisionQueue(sidebarOrder, [card('c', 30), card('b', 20), card('a', 10)], new Set(['needs:C0TEST2:2.2', 'card:b']));
  assert.deepEqual(queue.map(d => d.id), ['card:a', 'card:c', 'needs:C0TEST3:3.3', 'needs:C0TEST1:1.1']);
});

test('the queue keeps its place: the same decision while it waits, and the next one once it is answered', () => {
  const queue = [{ id: 'x' }, { id: 'y' }, { id: 'z' }];
  assert.equal(pick(queue, 'y', 1), 1);
  assert.equal(pick([{ id: 'x' }, { id: 'z' }], 'y', 1), 1);
  assert.equal(pick([{ id: 'x' }], 'z', 2), 0);
  assert.equal(pick([], 'x', 0), -1);
  assert.equal(pick([{ id: 'new' }, ...queue], 'y', 1), 2);
});

test('an answer stays hidden only while Kage still lists it, so a new ask in the same thread shows again', () => {
  const answered = new Set(['needs:C0TEST1:1.1', 'card:a']);
  assert.deepEqual([...stillListed(answered, ['needs:C0TEST1:1.1', 'card:a', 'card:b'])], [...answered]);
  assert.deepEqual([...stillListed(answered, ['card:a'])], ['card:a']);
});

test('after an answer the queue moves to a named decision, the next one in place, so a list change cannot swap what is on screen', () => {
  const queue = [{ id: 'x' }, { id: 'y' }, { id: 'z' }];
  assert.equal(nextAfter(queue, 'y', 1), 'z');
  assert.equal(nextAfter(queue, 'z', 2), 'y');
  assert.equal(nextAfter([{ id: 'x' }], 'x', 0), undefined);
});
