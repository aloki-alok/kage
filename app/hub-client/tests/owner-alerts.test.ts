import { test } from 'node:test';
import assert from 'node:assert/strict';
import { badgeCount, runnerAlert } from '../alerts.ts';

const failing = { state: 'failing' as const, via: 'sdk' as const, since: 10, at: 30, cause: 'signed-out', fix: 'Sign in with /login.', detail: 'authentication_failed' };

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

