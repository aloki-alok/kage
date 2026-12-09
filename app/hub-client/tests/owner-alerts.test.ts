import { test } from 'node:test';
import assert from 'node:assert/strict';
import { badgeCount, ownerAlerts, runnerAlert } from '../alerts.ts';
import type { SideRow } from '../sidebar.ts';

const card = { id: 'c1', key: 'C0TEST1:1.1', tool: 'Bash', preview: 'git push', at: 40, always: false };
const ask: SideRow = { kind: 'needs', key: 'C0TEST2:2.2', title: 'Merge it?', sub: '#ops', mark: 'needs', meta: '' };
const failing = { state: 'failing' as const, via: 'sdk' as const, since: 10, at: 30, cause: 'signed-out', fix: 'Sign in with /login.', detail: 'authentication_failed' };

test('Alerts list what waits on the owner first, then incidents, setup problems, updates and results newest first, and leave plain notices to the conversation (#838)', () => {
  const alerts = ownerAlerts({
    cards: [card], needs: [ask], runner: failing,
    notes: [{ at: 5, text: 'Slack is down', kind: 'incident' }, { at: 6, text: 'Held an email', kind: 'notice' }, { at: 20, text: 'Updated Kage', kind: 'update' }, { at: 25, text: 'Replied to Sam', kind: 'result' }],
  });
  assert.deepEqual(alerts.map(a => [a.kind, a.id]), [
    ['decision', 'card:c1'], ['question', 'needs:C0TEST2:2.2:Merge it?'], ['runner', 'runner'],
    ['result', 'note-25'], ['update', 'note-20'], ['incident', 'note-5'],
  ]);
});

test('a task alert links to its task, and a setup alert stands alone with its fix', () => {
  const [decision, question, setup] = ownerAlerts({ cards: [card], needs: [ask], runner: failing, notes: [] });
  assert.equal(decision?.kind === 'decision' && decision.key, 'C0TEST1:1.1');
  assert.equal(question?.kind === 'question' && question.row.key, 'C0TEST2:2.2');
  assert.ok(setup?.kind === 'runner' && !('key' in setup));
  assert.equal(setup?.kind === 'runner' && setup.fix, 'Sign in with /login.');
});

test('one failing runner makes one alert, and a runner that answered again clears it without touching the decisions', () => {
  const before = ownerAlerts({ cards: [card], needs: [], runner: failing, notes: [] });
  const after = ownerAlerts({ cards: [card], needs: [], runner: { state: 'ready', via: 'sdk', at: 50 }, notes: [] });
  assert.equal(before.filter(a => a.id === 'runner').length, 1);
  assert.deepEqual(after.map(a => a.id), ['card:c1']);
});

test('an unchecked or unknown runner is not an alert: nothing ran yet, so nothing failed', () => {
  assert.deepEqual(ownerAlerts({ cards: [], needs: [], runner: { state: 'unchecked', via: 'sdk' }, notes: [] }), []);
  assert.deepEqual(ownerAlerts({ cards: [], needs: [], runner: { state: 'unknown' }, notes: [] }), []);
});

test('the runner turning to failing sends one Mac notification with its fix, and staying failing or recovering sends none', () => {
  const ready = { state: 'ready' as const, via: 'sdk' as const, at: 1 };
  assert.deepEqual(runnerAlert(ready, failing), { title: 'Kage cannot run Claude Code', body: 'Sign in with /login.' });
  assert.equal(runnerAlert({ state: 'unknown' }, failing), undefined);
  assert.equal(runnerAlert(failing, { ...failing, at: 99 }), undefined);
  assert.equal(runnerAlert(failing, ready), undefined);
  assert.equal(runnerAlert(undefined, failing), undefined);
});

test('the Dock counts a failing runner beside the asks and cards', () => {
  assert.equal(badgeCount(undefined, 2, failing), 3);
  assert.equal(badgeCount(undefined, 2, { state: 'unchecked', via: 'sdk' }), 2);
});

test('two notes at the same moment are two alerts with their own ids', () => {
  const ids = ownerAlerts({ cards: [], needs: [], runner: { state: 'unknown' }, notes: [{ at: 5, text: 'Slack is down', kind: 'incident' }, { at: 5, text: 'Mail failed', kind: 'incident' }] }).map(a => a.id);
  assert.equal(new Set(ids).size, 2);
});
