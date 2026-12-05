import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AppCard } from '../../../src/core/app-contract.ts';
import { afterAnswer, answerFor, decisionQueue, nextAfter, pick, sameThread, stillListed } from '../decisions.ts';
import { rowId, type SideRow } from '../sidebar.ts';

const ask = (key: string, title: string): SideRow => ({ kind: 'needs', key, title, mark: 'needs', meta: '1h', opens: [key] });
const card = (id: string, at: number): AppCard => ({ id, key: 'C0TEST9:9.9', tool: 'Bash', preview: 'ls', at, always: false });

test('approval cards come first, oldest first, then asks in the order the sidebar lists them, and an answered one drops out', () => {
  const [newest, middle, oldest] = [ask('C0TEST3:3.3', 'Newest?'), ask('C0TEST2:2.2', 'Middle?'), ask('C0TEST1:1.1', 'Oldest?')];
  const queue = decisionQueue([newest!, middle!, oldest!], [card('c', 30), card('b', 20), card('a', 10)], new Set([rowId(middle!), 'card:b']));
  assert.deepEqual(queue.map(d => d.id), ['card:a', 'card:c', rowId(newest!), rowId(oldest!)]);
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

test('two asks open in one thread are two decisions, so an answer meant for one never goes to the other', () => {
  const queue = decisionQueue([ask('C0TEST1:1.1', 'Delete the branch?'), ask('C0TEST1:1.1', 'Force-push main?')], [], new Set());
  assert.equal(new Set(queue.map(d => d.id)).size, 2);
  assert.equal(pick(queue, queue[1]!.id, 0), 1);
  assert.deepEqual(decisionQueue([ask('C0TEST1:1.1', 'Delete the branch?'), ask('C0TEST1:1.1', 'Force-push main?')], [], new Set([queue[0]!.id])).map(d => d.id), [queue[1]!.id]);
});

test('an answer names its question only when the thread has two asks open, so a lone Yes stays the plain word the hub learns from', () => {
  assert.equal(answerFor('Force-push main?', 'Yes', 2), 'Yes (answering "Force-push main?")');
  assert.equal(answerFor('Force-push main?', '  only after CI  ', 2), 'only after CI (answering "Force-push main?")');
  assert.equal(answerFor('Force-push main?', ' Yes ', 1), 'Yes');
});

test('answering one ask hides every ask in its thread, since Kage closes them together', () => {
  const queue = decisionQueue([ask('C0TEST1:1.1', 'Delete the branch?'), ask('C0TEST2:2.2', 'Deploy?'), ask('C0TEST1:1.1', 'Force-push main?')], [card('a', 1)], new Set());
  assert.deepEqual(sameThread(queue, queue[1]!), [queue[1]!.id, queue[3]!.id]);
  assert.deepEqual(sameThread(queue, queue[0]!), [queue[0]!.id]);
});

test('after an answer closes a thread, the queue moves to the next decision in place and skips none', () => {
  const queue = decisionQueue([ask('T:1', 'A1?'), ask('U:1', 'B?'), ask('T:1', 'A2?'), ask('V:1', 'D?'), ask('W:1', 'E?')], [], new Set());
  const after = afterAnswer(queue, queue[2]!);
  assert.deepEqual(after.closed, [queue[0]!.id, queue[2]!.id]);
  assert.equal(after.next, queue[3]!.id);
  assert.equal(afterAnswer(queue, queue[4]!).next, queue[3]!.id);
});
