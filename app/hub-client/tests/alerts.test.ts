import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertsBetween, badgeCount, inboxTabs, type OwnerAlert } from '../alerts.ts';
import { MAIN_ROW, type SideRow, type Sidebar } from '../sidebar.ts';

const row = (key: string, title: string, mark: SideRow['mark'], sub?: string): SideRow => ({ kind: 'chat', key, title, mark, meta: '', ...(sub && { sub }) });
const ask = (key: string, title: string, sub: string): SideRow => ({ ...row(key, title, 'needs', sub), kind: 'needs' });
const sidebar = (needs: SideRow[], chats: SideRow[]): Sidebar => ({ pinned: MAIN_ROW, needs, chats: [{ title: 'Today', rows: chats }], known: [], jobs: [], kagelets: [], connectors: [], mine: [], archived: [] });

test('opening the app alerts nothing, so a full list of old asks never floods the screen', () => {
  assert.deepEqual(alertsBetween(undefined, sidebar([ask('C0TEST1:1.1', 'Merge it?', '#ops')], [row('mac:m1', 'Draft', 'work')])), []);
});

test('a new ask alerts once, with its place, and an ask already listed stays quiet', () => {
  const before = sidebar([ask('C0TEST1:1.1', 'Merge it?', '#ops')], []);
  const after = sidebar([ask('C0TEST1:1.1', 'Merge it?', '#ops'), ask('C0TEST2:2.2', 'Deploy now?', 'DM with Kage')], []);
  assert.deepEqual(alertsBetween(before, after), [{ title: 'Kage needs you', body: 'Deploy now? · DM with Kage' }]);
  assert.deepEqual(alertsBetween(after, after), []);
});

test('a chat that stops working says it finished, and one that only asks next alerts as an ask, not twice', () => {
  const before = sidebar([], [row('mac:m1', 'Draft the update', 'work', 'Mac'), row('C0TEST3:3.3', 'Check deploy', 'work')]);
  const after = sidebar([ask('C0TEST3:3.3', 'Deploy it?', '#ops')], [row('mac:m1', 'Draft the update', 'mac', 'Mac'), row('C0TEST3:3.3', 'Check deploy', 'needs')]);
  assert.deepEqual(alertsBetween(before, after), [
    { title: 'Kage needs you', body: 'Deploy it? · #ops' },
    { title: 'Kage finished', body: 'Draft the update · Mac' },
  ]);
});

test('the Dock shows every ask and every card waiting on the owner', () => {
  assert.equal(badgeCount(sidebar([ask('C0TEST1:1.1', 'a', 'x'), ask('C0TEST2:2.2', 'b', 'y')], []), 3), 5);
  assert.equal(badgeCount(undefined, 0), 0);
});

test('the inbox sorts alerts into Needs you, Activity and Setup, and counts only what waits on the owner', () => {
  const alerts: OwnerAlert[] = [
    { kind: 'decision', id: 'card:1', at: 1, key: 'k', tool: 'Bash', preview: 'ls' },
    { kind: 'runner', id: 'runner', at: 2, since: 1, fix: 'Sign in' },
    { kind: 'result', id: 'note-3', at: 3, text: 'Done' },
    { kind: 'incident', id: 'note-4', at: 4, text: 'Failed' },
    { kind: 'setup', id: 'note-5', at: 5, text: 'Connect Slack' },
  ];
  const tabs = inboxTabs(alerts);
  assert.deepEqual(tabs.needs.map(a => a.id), ['card:1', 'runner']);
  assert.deepEqual(tabs.activity.map(a => a.id), ['note-3', 'note-4']);
  assert.deepEqual(tabs.setup.map(a => a.id), ['note-5']);
});
