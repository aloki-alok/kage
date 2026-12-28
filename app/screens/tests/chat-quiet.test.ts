import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atRest, homeHeldBy, jobNow, quietLine } from '../chat-quiet.ts';
import { MAIN_ROW, type Sidebar, type SideRow } from '../../hub-client/sidebar.ts';

const nothing = { full: [], done: [], lost: [] };
const chat = { loaded: true, items: 0, cards: nothing, sending: false, text: 'No messages yet.' };

test('an empty chat with nothing waiting says so', () => {
  assert.equal(quietLine(chat), 'No messages yet.');
});

test('a chat that is loading, has messages, shows a card or is sending stays silent', () => {
  assert.equal(quietLine({ ...chat, loaded: false }), undefined);
  assert.equal(quietLine({ ...chat, items: 1 }), undefined);
  assert.equal(quietLine({ ...chat, sending: true }), undefined);
  for (const slot of ['full', 'done', 'lost']) assert.equal(quietLine({ ...chat, cards: { ...nothing, [slot]: [1] } }), undefined, slot);
});

const MIN = 60_000, now = 1_000 * MIN;
const rested = { loaded: true, last: now - 31 * MIN, seen: now - 31 * MIN, now, busy: false };

test('the main chat rests when all of it is read and 30 minutes passed', () => {
  assert.equal(atRest(rested), true);
  assert.equal(atRest({ ...rested, last: 0, seen: 0 }), true, 'no messages at all');
});

test('the main chat does not rest while it loads, is fresh, holds something unread or is busy', () => {
  assert.equal(atRest({ ...rested, loaded: false }), false);
  assert.equal(atRest({ ...rested, last: now - 29 * MIN, seen: now }), false);
  assert.equal(atRest({ ...rested, seen: rested.last - 1 }), false);
  assert.equal(atRest({ ...rested, busy: true }), false);
});

const row = (key: string, extra: Partial<SideRow> = {}): SideRow => ({ kind: 'chat', key, title: key, mark: 'idle', meta: '', ...extra });
const listed = (...rows: SideRow[]): Sidebar => ({ pinned: MAIN_ROW, needs: [], handled: [], chats: [{ title: 'Working', rows }], known: [], jobs: [], kagelets: [], connectors: [], archived: [] });

test('the job shown on the quiet page is the chat Kage worked in last', () => {
  assert.equal(jobNow(listed(row('old', { mark: 'work', at: 1 }), row('new', { mark: 'work', at: 2 }), row('idle', { at: 3 })))?.key, 'new');
});

test('a chat that only waits its turn, or that the owner holds in a terminal, is not shown as work', () => {
  assert.equal(jobNow(listed(row('a', { mark: 'queued' }), row('b', { mark: 'held' }))), undefined);
});

test('home cannot say all is done while Kage cannot run, is limited, has a waiting chat or a failed job', () => {
  const fine = { sidebar: listed(row('a', { mark: 'work' }), row('b')), runnerFix: undefined, notice: undefined };
  assert.equal(homeHeldBy(fine), false);
  assert.equal(homeHeldBy({ ...fine, runnerFix: 'Sign in again.' }), true);
  assert.equal(homeHeldBy({ ...fine, notice: 'At the usage limit until 15:00.' }), true);
  for (const mark of ['queued', 'held'] as const) assert.equal(homeHeldBy({ ...fine, sidebar: listed(row('a', { mark })) }), true, mark);
  const job = row('j', { kind: 'job', mark: 'failed' }), kagelet = row('k', { kind: 'kagelet', mark: 'failed' });
  assert.equal(homeHeldBy({ ...fine, sidebar: { ...fine.sidebar, jobs: [job] } }), true);
  assert.equal(homeHeldBy({ ...fine, sidebar: { ...fine.sidebar, kagelets: [kagelet] } }), true);
});
