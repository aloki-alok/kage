import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPhoneRoutes, type Page } from '../phone-route.ts';
import { swipesByItself } from '../own-back.ts';

const chat: Page = { at: 'chat', id: 'chat:C1:1.0' };
const other: Page = { at: 'chat', id: 'chat:C2:2.0' };

function setup({ state = null as unknown, link = undefined as string | undefined, swipes = true } = {}) {
  const entries: unknown[] = [state], calls: string[] = [];
  let at = 0;
  const pending: number[] = [];
  const past = {
    get state() { return entries[at]; },
    pushState(next: unknown) { calls.push('push'); entries.splice(++at, entries.length, next); },
    replaceState(next: unknown) { calls.push('replace'); entries[at] = next; },
    back() { calls.push('back'); pending.push(1); },
    go(delta: number) { calls.push(`go${delta}`); pending.push(-delta); },
  };
  const routes = createPhoneRoutes(past, link, { swipes });
  const settle = () => { while (pending.length) { at -= pending.shift() ?? 0; routes.popped(entries[at]); } };
  const swipe = () => { routes.popped(entries[--at]); };
  const forward = () => { routes.popped(entries[++at]); settle(); };
  return { routes, calls, entries, settle, swipe, forward, spot: () => routes.now().spot, move: () => routes.now().move, depth: () => at };
}

test('a phone left on a page that moved opens the page that holds it now', () => {
  const left = (page: unknown) => setup({ state: { kagePhone: { tab: 'settings', stack: [page] } } }).spot();
  assert.deepEqual(left({ at: 'settings', section: 'work' }), { tab: 'settings', stack: [{ at: 'settings', section: 'kage' }] });
  assert.deepEqual(left({ at: 'settings', section: 'look' }), { tab: 'settings', stack: [{ at: 'settings', section: 'you' }] });
  assert.deepEqual(left({ at: 'connectors' }), { tab: 'settings', stack: [{ at: 'settings', section: 'connectors' }] });
  assert.deepEqual(left({ at: 'settings', section: 'nope' }), { tab: 'kage', stack: [] });
});

test('it opens on the Kage tab with nothing pushed', () => {
  const { spot, depth } = setup();
  assert.deepEqual(spot(), { tab: 'kage', stack: [] });
  assert.equal(depth(), 0);
});

test('switching tabs replaces the entry, so back never walks through tabs', () => {
  const { routes, spot, move, depth } = setup();
  routes.tab('chats');
  routes.tab('settings');
  assert.deepEqual(spot(), { tab: 'settings', stack: [] });
  assert.equal(move(), 'none');
  assert.equal(depth(), 0);
});

test('opening a chat pushes an entry, and opening it again does not', () => {
  const { routes, spot, move, depth } = setup();
  routes.tab('chats');
  routes.push(chat);
  routes.push(chat);
  assert.deepEqual(spot(), { tab: 'chats', stack: [chat] });
  assert.equal(move(), 'push');
  assert.equal(depth(), 1);
});

test('the back button animates, an edge swipe does not', () => {
  const tapped = setup();
  tapped.routes.push(chat);
  tapped.routes.back();
  tapped.settle();
  assert.equal(tapped.move(), 'pop');
  assert.deepEqual(tapped.spot().stack, []);
  const swiped = setup();
  swiped.routes.push(chat);
  swiped.swipe();
  assert.equal(swiped.move(), 'none');
  assert.deepEqual(swiped.spot().stack, []);
});

test('two taps on back go back once, and back with nothing pushed does nothing', () => {
  const { routes, calls, settle } = setup();
  routes.back();
  routes.push(chat);
  routes.back();
  routes.back();
  settle();
  assert.equal(calls.filter(c => c === 'back').length, 1);
});

test('a chat that moves on by itself takes the place of the one before it', () => {
  const { routes, spot, depth } = setup();
  routes.push(chat);
  routes.swap(other);
  assert.deepEqual(spot().stack, [other]);
  assert.equal(depth(), 1);
});

test('back closes an open sheet first and leaves the page where it was', () => {
  const { routes, swipe, spot, depth } = setup();
  let closed = 0;
  routes.push(chat);
  routes.sheet(() => closed++);
  assert.equal(depth(), 2);
  swipe();
  assert.equal(closed, 1);
  assert.deepEqual(spot().stack, [chat]);
  assert.equal(depth(), 1);
});

test('a sheet closed by hand gives its history entry back', () => {
  const { routes, settle, depth, spot } = setup();
  let closed = 0;
  const release = routes.sheet(() => closed++);
  release();
  release();
  settle();
  assert.equal(depth(), 0);
  assert.equal(closed, 0);
  assert.deepEqual(spot(), { tab: 'kage', stack: [] });
});

test('a page opened while a sheet is open shuts the sheet and takes its entry', () => {
  const { routes, settle, depth, spot } = setup();
  routes.tab('chats');
  let closed = 0;
  const release = routes.sheet(() => closed++);
  routes.push(chat);
  release();
  settle();
  assert.equal(closed, 1);
  assert.equal(depth(), 1);
  assert.deepEqual(spot().stack, [chat]);
});

test('a tab chosen from a sheet opens, and its page goes back to that tab', () => {
  const { routes, settle, depth, spot } = setup();
  routes.tab('chats');
  let closed = 0;
  const release = routes.sheet(() => closed++);
  routes.tab('settings');
  routes.push({ at: 'settings', section: 'connectors' });
  release();
  settle();
  assert.equal(closed, 1);
  assert.deepEqual(spot(), { tab: 'settings', stack: [{ at: 'settings', section: 'connectors' }] });
  assert.equal(depth(), 1);
  routes.back();
  settle();
  assert.deepEqual(spot(), { tab: 'settings', stack: [] });
});

test('a tab chosen over pages takes them all down, so back never walks into the old tab', () => {
  const { routes, settle, depth, spot } = setup();
  routes.tab('chats');
  routes.push(chat);
  routes.sheet(() => undefined);
  routes.tab('settings');
  settle();
  assert.deepEqual(spot(), { tab: 'settings', stack: [] });
  assert.equal(depth(), 0);
});

test('after a reload the entry a sheet left behind is dropped, so the next back works', () => {
  const first = setup();
  first.routes.tab('chats');
  first.routes.push(chat);
  first.routes.sheet(() => undefined);
  const again = setup({ state: first.entries.at(-1) });
  again.routes.start();
  again.routes.start();
  assert.deepEqual(again.calls, ['back']);
  assert.deepEqual(again.spot(), { tab: 'chats', stack: [chat] });
});

test('where the phone does not animate its own back, the page slides out', () => {
  const android = setup({ swipes: false });
  android.routes.push(chat);
  android.swipe();
  assert.equal(android.move(), 'pop');
});

test('back that only shuts a sheet moves no page', () => {
  const android = setup({ swipes: false });
  android.routes.push(chat);
  android.routes.sheet(() => undefined);
  android.swipe();
  assert.equal(android.move(), 'none');
});

test('closing a sheet that sits on another leaves the one under it open', () => {
  const { routes, settle } = setup();
  let closed = 0;
  routes.sheet(() => closed++);
  routes.sheet(() => undefined)();
  settle();
  assert.equal(closed, 0);
});

test('a move asked for while a sheet entry is still going away waits for it', () => {
  const { routes, settle, depth, spot } = setup();
  routes.sheet(() => undefined)();
  routes.push(chat);
  assert.deepEqual(spot().stack, []);
  settle();
  assert.deepEqual(spot().stack, [chat]);
  assert.equal(depth(), 1);
});

test('a link to a chat opens it with the chat list behind', () => {
  const { spot, depth, routes, settle } = setup({ link: 'chat:C1:1.0' });
  assert.deepEqual(spot(), { tab: 'chats', stack: [chat] });
  assert.equal(depth(), 1);
  routes.back();
  settle();
  assert.deepEqual(spot(), { tab: 'chats', stack: [] });
});

test('a link to the main chat opens the Kage tab', () => {
  const { spot, depth } = setup({ link: 'main:dm' });
  assert.deepEqual(spot(), { tab: 'kage', stack: [] });
  assert.equal(depth(), 0);
});

test('a reload keeps the place, and junk in history.state does not', () => {
  const kept = setup({ state: { kagePhone: { tab: 'chats', stack: [chat] } } });
  assert.deepEqual(kept.spot(), { tab: 'chats', stack: [chat] });
  for (const state of [null, 3, { kagePhone: { tab: 'nope', stack: [] } }, { kagePhone: { tab: 'chats', stack: [{ at: 'chat' }] } }, { kagePhone: { tab: 'chats' } }]) {
    assert.deepEqual(setup({ state }).spot(), { tab: 'kage', stack: [] }, JSON.stringify(state));
  }
});

test('watchers hear every move until they leave', () => {
  const { routes } = setup();
  const heard: string[] = [];
  const stop = routes.watch(now => heard.push(`${now.spot.tab}${now.spot.stack.length}`));
  routes.tab('needs');
  stop();
  routes.push(chat);
  assert.deepEqual(heard, ['kage0', 'needs0']);
});

test('a sheet that closes before its entry is written leaves no entry behind', () => {
  const { routes, settle, depth } = setup();
  routes.sheet(() => undefined)();
  routes.sheet(() => undefined)();
  settle();
  assert.equal(depth(), 0);
});

test('a settings section is a page: it comes back after a reload, and an unknown one does not', () => {
  const page: Page = { at: 'settings', section: 'voice' };
  const { routes, entries } = setup();
  routes.tab('settings');
  routes.push(page);
  assert.deepEqual(setup({ state: entries.at(-1) }).spot(), { tab: 'settings', stack: [page] });
  assert.deepEqual(setup({ state: { kagePhone: { tab: 'settings', stack: [{ at: 'settings', section: 'nope' }] } } }).spot(), { tab: 'kage', stack: [] });
});

test('an iPhone or iPad animates its own back, an Android phone does not', () => {
  assert.equal(swipesByItself('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5), true);
  assert.equal(swipesByItself('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), true);
  assert.equal(swipesByItself('Mozilla/5.0 (Linux; Android 15; Pixel 9)', 5), false);
});

test('forward onto an entry whose sheet is gone steps off it, so the next back is not eaten', () => {
  const { routes, swipe, forward, spot, depth } = setup();
  routes.push(chat);
  routes.sheet(() => undefined);
  swipe();
  forward();
  assert.equal(depth(), 1);
  swipe();
  assert.deepEqual(spot().stack, []);
});

test('forward onto the second of two sheets steps back to the one still open', () => {
  const { routes, swipe, forward, depth } = setup();
  let closed = 0;
  routes.sheet(() => closed++);
  routes.sheet(() => closed++);
  swipe();
  forward();
  assert.equal(depth(), 1);
  assert.equal(closed, 1);
  swipe();
  assert.equal(closed, 2);
});

test('back pressed while a sheet still closes waits for it, so the browser never drops it', () => {
  const { routes, calls, settle, spot, move } = setup();
  routes.push(other);
  routes.push(chat);
  const shut = routes.sheet(() => {});
  shut();
  routes.back();
  routes.back();
  assert.equal(calls.filter(c => c === 'back').length, 1);
  settle();
  assert.deepEqual(spot().stack, [other]);
  assert.equal(move(), 'pop');
});
