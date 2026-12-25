import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PhoneView } from '../../../src/core/app-contract.ts';
import { watchPhones } from '../phone-watch.ts';

const view = (name: string): PhoneView => ({ on: true, wanted: true, address: name, pairing: { state: 'closed', coming: false, triesLeft: 5, waiting: [] }, phones: [] });

function held<T>() {
  let done!: (value: T) => void;
  const promise = new Promise<T>(resolve => { done = resolve; });
  return { promise, done };
}

test('a look shows the view, and a failed look says why and keeps the last one', async () => {
  const shown: string[] = [], why: string[] = [];
  let next: Awaited<ReturnType<Parameters<typeof watchPhones>[0]['look']>> = { ok: true, view: view('a') };
  const watch = watchPhones({ look: async () => next, change: async () => next, onView: v => shown.push(v.address!), onWhy: w => why.push(w ?? '') });
  await watch.look();
  next = { ok: false, why: 'gone' };
  await watch.look();
  assert.deepEqual(shown, ['a']);
  assert.deepEqual(why, ['', 'gone']);
});

test('an old look that answers after a change does not put the screen back', async () => {
  const shown: string[] = [], slow = held<{ ok: true; view: PhoneView }>();
  const watch = watchPhones({ look: () => slow.promise, change: async () => ({ ok: true, view: view('after') }), onView: v => shown.push(v.address!), onWhy: () => undefined });
  const looking = watch.look();
  await watch.change('open');
  slow.done({ ok: true, view: view('before') });
  await looking;
  assert.deepEqual(shown, ['after']);
});

test('a refused change looks again, so the held port comes from the view, and keeps the sentence', async () => {
  const shown: string[] = [], why: (string | undefined)[] = [];
  const watch = watchPhones({ look: async () => ({ ok: true, view: view('held') }), change: async () => ({ ok: false, why: 'refused' }), onView: v => shown.push(v.address!), onWhy: w => why.push(w) });
  const got = await watch.change('on');
  assert.equal(got, undefined);
  assert.deepEqual(shown, ['held']);
  assert.equal(why.at(-1), 'refused');
});

test('no look starts while a change is on its way', async () => {
  let looks = 0;
  const slow = held<{ ok: true; view: PhoneView }>();
  const watch = watchPhones({ look: async () => { looks++; return { ok: true, view: view('x') }; }, change: () => slow.promise, onView: () => undefined, onWhy: () => undefined });
  const changing = watch.change('on');
  await watch.look();
  assert.equal(looks, 0);
  slow.done({ ok: true, view: view('y') });
  await changing;
  await watch.look();
  assert.equal(looks, 1);
});

test('a refusal goes away once the problem behind it is gone', async () => {
  const why: (string | undefined)[] = [];
  let now: PhoneView = { ...view('a'), problem: 'Tailscale is not running.' };
  const watch = watchPhones({ look: async () => ({ ok: true, view: now }), change: async () => ({ ok: false, why: 'Tailscale is not running.' }), onView: () => undefined, onWhy: w => why.push(w) });
  await watch.change('on');
  assert.equal(why.at(-1), 'Tailscale is not running.');
  now = view('a');
  await watch.look();
  assert.equal(why.at(-1), undefined);
});

test('a refusal after a problem was fixed stays on the next look', async () => {
  const why: (string | undefined)[] = [];
  const now = { view: { ...view('a'), problem: 'Tailscale is not running.' } as PhoneView, refuse: false };
  const watch = watchPhones({ look: async () => ({ ok: true, view: now.view }), change: async () => (now.refuse ? { ok: false, why: 'That name is too long.' } : { ok: true, view: now.view }), onView: () => undefined, onWhy: w => why.push(w) });
  await watch.look();
  now.view = view('a');
  await watch.change('on');
  now.refuse = true;
  await watch.change('rename');
  await watch.look();
  assert.equal(why.at(-1), 'That name is too long.');
});
