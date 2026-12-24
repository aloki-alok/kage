import { waitsHere } from '../../hub-client/answer-place.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAnswers } from '../answers.ts';
import type { ActResult } from '../../hub-client/chat.ts';
import type { Wait } from '../../hub-client/sidebar.ts';

const ask = (id: string, more: Partial<Wait> = {}): Wait => ({ id, kind: 'question', key: 'C1:1.0', headline: `Ship ${id}?`, at: 1, ...more });
const yes = { by: 'button', label: 'Yes' } as const;
const noDraft = () => '';

function setup() {
  const sent: string[] = [], replies: ((r: ActResult) => void)[] = [];
  const store = createAnswers({ act: action => { sent.push(action); return new Promise(done => replies.push(done)); } });
  const reply = (r: ActResult = { ok: true }) => replies.shift()?.(r);
  const answer = async (w: Wait, chat = 'chat:a', r: ActResult = { ok: true }) => { const sending = store.send(w, yes, chat); reply(r); return sending; };
  return { store, sent, reply, answer };
}

test('a decision being sent cannot be sent again from anywhere', async () => {
  const { store, sent, reply } = setup();
  const first = store.send(ask('a'), yes, 'chat:a');
  assert.deepEqual(store.tried().a, { busy: 'Yes' });
  const again = store.send(ask('a'), yes, 'needs-you');
  assert.equal(sent.length, 1);
  assert.equal(await again, undefined);
  reply();
  assert.deepEqual(await first, { ok: true });
});

test('an answered decision is gone everywhere and cannot be sent again', async () => {
  const { store, sent, answer } = setup();
  let heard = 0;
  store.watch(() => { heard += 1; });
  await answer(ask('a'));
  assert.deepEqual(store.open([ask('a'), ask('b')]).map(w => w.id), ['b']);
  assert.deepEqual(store.done('chat:a'), [{ id: 'a', label: 'You answered “Yes”' }]);
  assert.deepEqual(store.done('chat:b'), []);
  const again = store.send(ask('a'), yes, 'chat:b');
  assert.equal(sent.length, 1);
  assert.equal(await again, undefined);
  assert.equal(heard, 2);
});

test('a refused answer comes back with its reason and can be sent again', async () => {
  const { store, sent, answer } = setup();
  await answer(ask('a'), 'chat:a', { ok: false, why: 'Kage is busy' });
  assert.deepEqual(store.open([ask('a')]).map(w => w.id), ['a']);
  assert.deepEqual(store.tried().a, { problem: 'Kage is busy' });
  assert.deepEqual(store.done('chat:a'), []);
  await answer(ask('a'));
  assert.equal(sent.length, 2);
  assert.equal(store.tried().a, undefined);
});

test('an answer stays hidden while the hub still lists it', async () => {
  const { store, answer } = setup();
  await answer(ask('a'));
  store.settle(new Set(['a']), noDraft);
  assert.deepEqual(store.open([ask('a')]), []);
});

test('the same id asked again after the hub dropped it shows and can be answered', async () => {
  const { store, sent, answer } = setup();
  await answer(ask('a'));
  store.settle(new Set(), noDraft);
  store.settle(new Set(['a']), noDraft);
  assert.deepEqual(store.open([ask('a')]).map(w => w.id), ['a']);
  await answer(ask('a'));
  assert.equal(sent.length, 2);
});

test('the chat keeps its last two answered lines and older ones do not pile up', async () => {
  const { store, answer } = setup();
  for (const id of ['a', 'b', 'c']) await answer(ask(id));
  await answer(ask('d'), 'chat:b');
  store.settle(new Set(['a']), noDraft);
  assert.equal(store.has('a'), true);
  store.settle(new Set(), noDraft);
  assert.deepEqual(['a', 'b', 'c', 'd'].map(store.has), [false, true, true, true]);
  assert.deepEqual(store.done('chat:a').map(d => d.id), ['b', 'c']);
});

test('a refusal and a shown question are forgotten once the decision no longer exists', async () => {
  const { store, answer } = setup();
  await answer(ask('a'), 'chat:a', { ok: false, why: 'no' });
  store.see([ask('a'), ask('b')], 'chat:a');
  store.settle(new Set(), id => (id === 'b' ? 'half a reply' : ''));
  assert.equal(store.has('a'), false);
  assert.deepEqual([...store.shown().keys()], ['b']);
  store.settle(new Set(), noDraft);
  assert.deepEqual([...store.shown().keys()], []);
});

test('a decision that vanishes mid send stays locked until the reply', async () => {
  const { store, sent, reply } = setup();
  const sending = store.send(ask('a'), yes, 'chat:a');
  store.see([ask('a')], 'chat:a');
  store.settle(new Set(), noDraft);
  const again = store.send(ask('a'), yes, 'chat:a');
  assert.equal(sent.length, 1);
  assert.equal(await again, undefined);
  assert.equal(store.shown().has('a'), true);
  reply();
  await sending;
  assert.equal(sent.length, 1);
});

test('on a phone the Kage chat shows only what Kage asked there, and the computer shows every chat', () => {
  const waits = [{ id: 'mine', key: 'main' }, { id: 'other', key: 'slack:C1:1' }].map(w => ({ ...w, kind: 'question' as const, headline: w.id, at: 0 }));
  const inChat = (w: { key: string }) => w.key === 'main';
  const ids = (main: boolean, phone: boolean) => waitsHere(waits, { main, phone, inChat }).map(w => w.id);
  assert.deepEqual(ids(true, true), ['mine']);
  assert.deepEqual(ids(true, false), ['mine', 'other']);
  assert.deepEqual(ids(false, false), ['mine']);
});

const dismiss = { by: 'dismiss' } as const;

function setupHeld() {
  const sent: string[] = [], gone: string[] = [], timers: (() => void)[] = [];
  let reply: ActResult = { ok: true };
  const store = createAnswers({
    act: async (action, fields) => { sent.push(`${action}:${String(fields.action)}`); return reply; },
    dismissed: id => { gone.push(id); },
    later: run => { timers.push(run); return () => { timers.splice(timers.indexOf(run), 1); }; },
  });
  return { store, sent, gone, timers, refuse: (why: string) => { reply = { ok: false, why }; } };
}

test('a dismissed question goes away at once, and undo brings it back with nothing sent', async () => {
  const { store, sent, timers } = setupHeld();
  assert.deepEqual(await store.send(ask('a'), dismiss, 'chat:a'), { ok: true });
  assert.deepEqual(store.open([ask('a')]), []);
  assert.deepEqual(store.done('chat:a'), [{ id: 'a', label: 'Done elsewhere: Ship a?', undo: true }]);
  store.undo('a');
  assert.deepEqual(store.open([ask('a')]).map(w => w.id), ['a']);
  assert.equal(timers.length, 0);
  assert.deepEqual(sent, []);
});

test('a dismissal nobody undid is sent once, and can no longer be undone', async () => {
  const { store, sent, timers } = setupHeld();
  await store.send(ask('a'), dismiss, 'chat:a');
  timers[0]!();
  store.flush();
  await Promise.resolve();
  store.undo('a');
  assert.deepEqual(sent, ['inbox:skip']);
  assert.deepEqual(store.open([ask('a')]), []);
  assert.deepEqual(store.done('chat:a'), [{ id: 'a', label: 'Done elsewhere: Ship a?' }]);
});

test('leaving the app sends a dismissal that still waited', async () => {
  const { store, sent, timers } = setupHeld();
  await store.send(ask('a'), dismiss, 'chat:a');
  store.flush();
  assert.deepEqual(sent, ['inbox:skip']);
  assert.equal(timers.length, 0);
});

test('a dismissal Kage refused brings the question back with the reason', async () => {
  const { store, timers, refuse } = setupHeld();
  refuse('Kage is busy');
  await store.send(ask('a'), dismiss, 'chat:a');
  timers[0]!();
  await new Promise(done => setImmediate(done));
  assert.deepEqual(store.open([ask('a')]).map(w => w.id), ['a']);
  assert.deepEqual(store.tried().a, { problem: 'Kage is busy' });
});

test('words typed under a dismissed question are let go only once Kage took the dismissal', async () => {
  const kept = setupHeld();
  await kept.store.send(ask('a'), dismiss, 'chat:a');
  assert.equal(kept.store.holding(), true);
  assert.deepEqual(kept.gone, []);
  kept.store.undo('a');
  assert.equal(kept.store.holding(), false);
  assert.deepEqual(kept.gone, []);
  await kept.store.send(ask('a'), dismiss, 'chat:a');
  kept.store.flush();
  await new Promise(done => setImmediate(done));
  assert.deepEqual(kept.gone, ['a']);
  const refused = setupHeld();
  refused.refuse('Kage is busy');
  await refused.store.send(ask('a'), dismiss, 'chat:a');
  refused.store.flush();
  await new Promise(done => setImmediate(done));
  assert.deepEqual(refused.gone, []);
});
