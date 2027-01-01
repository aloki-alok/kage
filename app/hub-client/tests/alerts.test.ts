import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertBaseline, alertsBetween, badgeCount, noteAlert } from '../alerts.ts';
import { MAIN_ROW, readSidebar, type SideRow, type Sidebar } from '../sidebar.ts';

const row = (key: string, title: string, mark: SideRow['mark'], sub?: string): SideRow => ({ kind: 'chat', key, title, mark, meta: '', ...(sub && { sub }) });
const ask = (key: string, title: string, sub: string): SideRow => ({ ...row(key, title, 'needs', sub), kind: 'needs' });
const sidebar = (needs: SideRow[], chats: SideRow[]): Sidebar => ({ pinned: MAIN_ROW, handled: [], needs, chats: [{ title: 'Today', rows: chats }], known: [], jobs: [], kagelets: [], connectors: [], archived: [] });

test('opening the app alerts nothing, so a full list of old asks never floods the screen', () => {
  assert.deepEqual(alertsBetween(undefined, sidebar([ask('C0TEST1:1.1', 'Merge it?', '#ops')], [row('mac:m1', 'Draft', 'work')])), []);
});

test('a new ask alerts once, without its contents, and an ask already listed stays quiet', () => {
  const before = sidebar([ask('C0TEST1:1.1', 'Merge it?', '#ops')], []);
  const after = sidebar([ask('C0TEST1:1.1', 'Merge it?', '#ops'), ask('C0TEST2:2.2', 'Deploy now?', 'DM with Kage')], []);
  assert.deepEqual(alertsBetween(before, after), [{ kind: 'ask', key: 'C0TEST2:2.2', question: 'Deploy now?' }]);
  assert.deepEqual(alertsBetween(after, after), []);
});

test('a chat that stops working says it finished, and one that only asks next alerts as an ask, not twice', () => {
  const before = sidebar([], [row('mac:m1', 'Draft the update', 'work', 'Mac'), row('C0TEST3:3.3', 'Check deploy', 'work')]);
  const after = sidebar([ask('C0TEST3:3.3', 'Deploy it?', '#ops')], [{ ...row('mac:m1', 'Draft the update', 'mac', 'Mac'), preview: 'Draft ready' }, row('C0TEST3:3.3', 'Check deploy', 'needs')]);
  assert.deepEqual(alertsBetween(before, after), [
    { kind: 'ask', key: 'C0TEST3:3.3', question: 'Deploy it?' },
    { kind: 'reply', key: 'mac:m1', main: false, title: 'Draft the update', preview: 'Draft ready' },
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
  assert.deepEqual(alertsBetween(s, s, [], [card]), [{ kind: 'card', key: 'C0TEST1:1.1', request: 'Squash merge PR 9' }]);
  assert.deepEqual(alertsBetween(s, s, [card], [card]), []);
});


test('the pinned DM alerts on completion without repeating the question or exposing private text', () => {
  const before: Sidebar = { ...sidebar([], []), pinned: { ...MAIN_ROW, mark: 'work' } };
  const after = { ...sidebar([], []), pinned: { ...MAIN_ROW, preview: 'Private reply' } };
  assert.deepEqual(alertsBetween(before, after), [{ kind: 'reply', key: MAIN_ROW.key, main: true, title: 'Kage', preview: 'Private reply' }]);
  assert.deepEqual(alertsBetween(before, { ...after, pinned: { ...MAIN_ROW, mark: 'needs' } }), []);
  const muted = readSidebar(before, { type: 'threads', rows: [{ key: MAIN_ROW.key, muted: true, state: 'idle' }] }, 10);
  assert.deepEqual(alertsBetween(before, muted), []);
});

test('a batch of private notes alerts once without showing history or the note text', () => {
  const old = [{ at: 10, text: 'private', kind: 'notice' as const }];
  const more = [...old, { ...old[0]!, at: 11, text: 'one' }, { ...old[0]!, at: 12, text: 'two' }];
  assert.equal(noteAlert(undefined, old), undefined);
  assert.equal(noteAlert(old, old), undefined);
  assert.deepEqual(noteAlert(old, more), { kind: 'note', key: MAIN_ROW.key, note: more[2] });
  assert.equal(noteAlert(more, old), undefined);
  assert.ok(noteAlert([], old));
});

test('main chat ignores a quiet finish and announces a changed reply once, even between polls', () => {
  const dm = (state: string, preview: string) => readSidebar(sidebar([], []), { type: 'threads', rows: [{ key: MAIN_ROW.key, state, preview }] }, 10);
  const quiet = dm('closed', 'Previous');
  const start = alertBaseline(quiet, dm('working', 'Checking'));
  const reply = dm('closed', 'Two calls need review');
  assert.deepEqual(alertsBetween(start, quiet), []);
  assert.equal(alertsBetween(start, reply).length, 1);
  assert.deepEqual(alertsBetween(quiet, reply), [{ kind: 'reply', key: MAIN_ROW.key, main: true, title: 'Kage', preview: 'Two calls need review' }]);
  assert.deepEqual(alertsBetween(reply, reply), []);
});

test('repeat notices stay quiet for the same interval as the main chat', () => {
  const note = { kind: 'incident' as const, at: 1, text: 'Connection lost' };
  assert.equal(noteAlert([note], [note, { ...note, at: 2 }]), undefined);
  assert.deepEqual(noteAlert([note], [note, { ...note, at: 86400001 }]), { kind: 'note', key: MAIN_ROW.key, note: { ...note, at: 86400001 } });
});

test('a failed main turn alerts once without announcing its progress text as a reply', () => {
  const start = sidebar([], []);
  const failed = readSidebar(start, { type: 'threads', rows: [{ key: MAIN_ROW.key, state: 'closed', failed: true, preview: 'Checking now' }] }, 20);
  assert.deepEqual(alertsBetween(start, failed), [{ kind: 'failed', key: MAIN_ROW.key, main: true, title: 'Kage' }]);
  assert.deepEqual(alertsBetween(failed, failed), []);
  assert.deepEqual(alertsBetween(start, { ...failed, pinned: { ...failed.pinned, muted: true } }), []);
});

test('routine updates stay in chat and an incident wins over a later update', () => {
  const update = { kind: 'update' as const, at: 2, text: 'New version' };
  const lost = { kind: 'incident' as const, at: 1, text: 'Private detail', reason: 'slackDown' };
  assert.equal(noteAlert([], [update]), undefined);
  assert.deepEqual(noteAlert([], [lost, update, { kind: 'result', at: 3, text: 'Done' }]), { kind: 'note', key: MAIN_ROW.key, note: lost });
});

test('routine Slack work stays quiet while a private answer shows its message with previews on', () => {
  const slack = { ...row('C0TEST1:1.1', 'Project', 'work'), connector: 'slack' };
  const mac = row('mac:m1', 'Task', 'work');
  const before = sidebar([], [slack, mac]);
  const after = sidebar([], [{ ...slack, mark: 'idle', preview: 'Completed in Slack' }, { ...mac, mark: 'mac', preview: 'Build passed' }]);
  assert.deepEqual(alertsBetween(before, after), [{ kind: 'reply', key: mac.key, main: false, title: 'Task', preview: 'Build passed' }]);
});

test('a private task that ends silently stays quiet and distinct replies can begin with the same text', () => {
  const chat = (mark: SideRow['mark'], replyAt: number) => sidebar([], [{ ...row('mac:one', 'Report', mark), preview: 'Result', replyAt }]);
  const before = chat('work', 10);
  assert.deepEqual(alertsBetween(before, chat('mac', 10)), []);
  assert.equal(alertsBetween(before, chat('mac', 15)).length, 1);
  assert.deepEqual(alertsBetween(before, chat('mac', 0)), []);
});

test('a question in the main chat alerts once, as the main chat, so the chat on screen stays quiet', () => {
  const before: Sidebar = { ...sidebar([], []), pinned: { ...MAIN_ROW, mark: 'work' } };
  const after: Sidebar = { ...sidebar([ask('D0TEST1:', 'Merge it?', 'DM with Kage')], []), pinned: { ...MAIN_ROW, preview: 'Merge it?' } };
  assert.deepEqual(alertsBetween(before, after), [{ kind: 'ask', key: MAIN_ROW.key, question: 'Merge it?' }]);
  assert.deepEqual(alertsBetween(before, { ...after, pinned: { ...after.pinned, muted: true } }), []);
});

test('a card for a bare command alerts with the command marked as code, so no character in it is lost', () => {
  const card = { id: 'c2', key: 'C0TEST1:1.1', tool: 'Bash', preview: 'rm *Build', at: 5, always: false, title: 'rm *Build' };
  assert.deepEqual(alertsBetween(sidebar([], []), sidebar([], []), [], [card]), [{ kind: 'card', key: 'C0TEST1:1.1', request: '`rm *Build`' }]);
});

test('a command still shows when the card has no title', () => {
  const card = { id: 'fern', key: 'mac:fern', tool: 'Bash', preview: 'RUN *Build', at: 5, always: false, title: '  ' };
  assert.deepEqual(alertsBetween(sidebar([], []), sidebar([], []), [], [card]), [{ kind: 'card', key: card.key, request: '`RUN *Build`' }]);
});
