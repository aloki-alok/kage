import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertsBetween, badgeCount, noteAlert } from '../alerts.ts';
import { MAIN_ROW, readSidebar, type SideRow, type Sidebar } from '../sidebar.ts';

const row = (key: string, title: string, mark: SideRow['mark'], sub?: string): SideRow => ({ kind: 'chat', key, title, mark, meta: '', ...(sub && { sub }) });
const ask = (key: string, title: string, sub: string): SideRow => ({ ...row(key, title, 'needs', sub), kind: 'needs' });
const sidebar = (needs: SideRow[], chats: SideRow[]): Sidebar => ({ pinned: MAIN_ROW, needs, chats: [{ title: 'Today', rows: chats }], known: [], jobs: [], kagelets: [], connectors: [], archived: [] });

test('opening the app alerts nothing, so a full list of old asks never floods the screen', () => {
  assert.deepEqual(alertsBetween(undefined, sidebar([ask('C0TEST1:1.1', 'Merge it?', '#ops')], [row('mac:m1', 'Draft', 'work')])), []);
});

test('a new ask alerts once, without its contents, and an ask already listed stays quiet', () => {
  const before = sidebar([ask('C0TEST1:1.1', 'Merge it?', '#ops')], []);
  const after = sidebar([ask('C0TEST1:1.1', 'Merge it?', '#ops'), ask('C0TEST2:2.2', 'Deploy now?', 'DM with Kage')], []);
  assert.deepEqual(alertsBetween(before, after), [{ title: 'Kage needs you', body: 'Open Kage to see the update.', key: 'C0TEST2:2.2' }]);
  assert.deepEqual(alertsBetween(after, after), []);
});

test('a chat that stops working says it finished, and one that only asks next alerts as an ask, not twice', () => {
  const before = sidebar([], [row('mac:m1', 'Draft the update', 'work', 'Mac'), row('C0TEST3:3.3', 'Check deploy', 'work')]);
  const after = sidebar([ask('C0TEST3:3.3', 'Deploy it?', '#ops')], [row('mac:m1', 'Draft the update', 'mac', 'Mac'), row('C0TEST3:3.3', 'Check deploy', 'needs')]);
  assert.deepEqual(alertsBetween(before, after), [
    { title: 'Kage needs you', body: 'Open Kage to see the update.', key: 'C0TEST3:3.3' },
    { title: 'Kage finished', body: 'Open Kage to see the update.', key: 'mac:m1' },
  ]);
});

test('the Dock shows every wait in the shared waits list', () => {
  assert.equal(badgeCount(3), 3);
  assert.equal(badgeCount(0), 0);
});

test('a new permission card alerts without its title or place, and a card already open stays quiet', () => {
  const card = { id: 'c1', key: 'C0TEST1:1.1', tool: 'Bash', preview: 'gh pr merge', at: 5, always: false, title: 'Squash merge PR 9', place: '#ops' };
  const s = sidebar([], []);
  assert.deepEqual(alertsBetween(s, s, undefined, [card]), []);
  const muted = sidebar([], [{ ...row(card.key, 'Private', 'needs'), muted: true }]);
  assert.deepEqual(alertsBetween(s, muted, [], [card]), []);
  assert.deepEqual(alertsBetween(s, s, [], [card]), [{ title: 'Kage needs you', body: 'Review a permission request in Kage.', key: 'C0TEST1:1.1' }]);
  assert.deepEqual(alertsBetween(s, s, [card], [card]), []);
});


test('the pinned DM alerts on completion without repeating the question or exposing private text', () => {
  const before: Sidebar = { ...sidebar([], []), pinned: { ...MAIN_ROW, mark: 'work' } };
  const after = sidebar([], []);
  assert.deepEqual(alertsBetween(before, after), [{ title: 'Kage', body: 'New activity in your main chat.', key: MAIN_ROW.key }]);
  assert.deepEqual(alertsBetween(before, { ...after, pinned: { ...MAIN_ROW, mark: 'needs' } }), []);
  const muted = readSidebar(before, { type: 'threads', rows: [{ key: MAIN_ROW.key, muted: true, state: 'idle' }] }, 10);
  assert.deepEqual(alertsBetween(before, muted), []);
});

test('a batch of private notes alerts once without showing history or the note text', () => {
  const old = [{ at: 10, text: 'private', kind: 'notice' as const }];
  const more = [...old, { ...old[0]!, at: 11 }, { ...old[0]!, at: 12 }];
  assert.equal(noteAlert(undefined, old), undefined);
  assert.equal(noteAlert(old, old), undefined);
  assert.deepEqual(noteAlert(old, more), { title: 'Kage', body: 'New activity in your main chat.', key: MAIN_ROW.key });
  assert.equal(noteAlert(more, old), undefined);
  assert.ok(noteAlert([], old));
});
