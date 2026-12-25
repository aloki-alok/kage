import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAIN, createRoutes, fromEntry, toEntry, type Route } from '../route.ts';

const chat: Route = { at: 'chat', id: 'chat:C1:1.0' };
const voice: Route = { at: 'settings', section: 'voice' };

function setup(state: unknown = null) {
  const entries: unknown[] = [state], calls: string[] = [];
  let at = 0;
  const past = {
    get state() { return entries[at]; },
    pushState(next: unknown) { calls.push('push'); entries.splice(++at, entries.length, next); },
    replaceState(next: unknown) { calls.push('replace'); entries[at] = next; },
    back() { calls.push('back'); },
  };
  const routes = createRoutes(past);
  const move = (by: number) => { at += by; routes.popped(entries[at]); };
  return { routes, calls, entries, back: () => move(-1), forward: () => move(1), here: () => routes.now().here };
}

test('every place survives a trip through a history entry', () => {
  for (const route of [MAIN, chat, voice, { at: 'settings', section: 'connectors' }, { at: 'new' }] as const) assert.deepEqual(fromEntry(toEntry(route)), route);
});

test('a page saved under its old name opens where its settings are now', () => {
  const opens = (kage: unknown) => fromEntry({ kage });
  assert.deepEqual(opens({ at: 'settings', section: 'work' }), { at: 'settings', section: 'kage' });
  assert.deepEqual(opens({ at: 'settings', section: 'look' }), { at: 'settings', section: 'you' });
  assert.deepEqual(opens({ at: 'connectors' }), { at: 'settings', section: 'connectors' });
});

test('anything unknown in history.state is the main chat', () => {
  const junk = [null, undefined, 3, 'x', {}, { kage: null }, { kage: { at: 'tabs' } }, { kage: { at: 'chat' } }, { kage: { at: 'chat', id: '' } }, { kage: { at: 'settings', section: 'nope' } }, { kage: { at: 'settings', section: 'toString' } }];
  for (const state of junk) assert.deepEqual(fromEntry(state), MAIN, JSON.stringify(state));
});

test('the first load replaces the entry with the main chat', () => {
  const { calls, entries, here } = setup({ kage: voice });
  assert.deepEqual(calls, ['replace']);
  assert.deepEqual(entries, [toEntry(MAIN)]);
  assert.deepEqual(here(), MAIN);
});

test('a person moving pushes an entry, and staying put does not', () => {
  const { routes, calls, here } = setup();
  routes.go(chat);
  routes.go(chat);
  routes.go(voice);
  routes.go({ at: 'settings', section: 'connectors' });
  assert.deepEqual(calls, ['replace', 'push', 'push', 'push']);
  assert.deepEqual(here(), { at: 'settings', section: 'connectors' });
});

test('an automatic move replaces the entry', () => {
  const { routes, calls, entries } = setup();
  routes.replace(chat);
  assert.deepEqual(calls, ['replace', 'replace']);
  assert.deepEqual(entries, [toEntry(chat)]);
});

test('back and forward follow the history without pushing again', () => {
  const { routes, calls, back, forward, here } = setup();
  routes.go(chat);
  routes.go(voice);
  back();
  assert.deepEqual(here(), chat);
  back();
  assert.deepEqual(here(), MAIN);
  forward();
  assert.deepEqual(here(), chat);
  assert.deepEqual(calls, ['replace', 'push', 'push']);
});

test('the new chat sheet sits over the place behind it', () => {
  const { routes, back, here } = setup();
  routes.go(voice);
  routes.go({ at: 'new' });
  assert.deepEqual(here(), { at: 'new' });
  assert.deepEqual(routes.now().behind, voice);
  back();
  assert.deepEqual(here(), voice);
});

test('closing the sheet goes back once, however often it is asked', () => {
  const { routes, calls, back } = setup();
  routes.go(chat);
  routes.leave();
  routes.go({ at: 'new' });
  routes.leave();
  routes.leave();
  assert.deepEqual(calls, ['replace', 'push', 'push', 'back']);
  back();
  routes.go({ at: 'new' });
  routes.leave();
  assert.equal(calls.filter(c => c === 'back').length, 2);
});

test('the chat started from the sheet takes its entry, so back never reopens the sheet', () => {
  const { routes, entries, back, here } = setup();
  routes.go({ at: 'new' });
  routes.go(chat);
  assert.deepEqual(entries, [toEntry(MAIN), toEntry(chat)]);
  back();
  assert.deepEqual(here(), MAIN);
});

test('watchers hear every move until they leave', () => {
  const { routes } = setup();
  const heard: Route[] = [];
  const stop = routes.watch(now => heard.push(now.here));
  routes.go(chat);
  stop();
  routes.go(voice);
  assert.deepEqual(heard, [MAIN, chat]);
});
