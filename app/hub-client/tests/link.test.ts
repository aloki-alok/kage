import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phoneLink } from '../link.ts';
import { readHealth, type Health } from '../health.ts';

const READY: Health = { kind: 'ready', connectors: [], runner: { state: 'unknown' } };

test('a phone that reaches Kage shows nothing about the connection', () => {
  assert.equal(phoneLink(READY, true), undefined);
  assert.equal(phoneLink(undefined, true), undefined);
});

test('each way to lose Kage says what is wrong in words a phone can act on', () => {
  const said = (health: Health, online = true) => phoneLink(health, online)?.title;
  assert.equal(said({ kind: 'closed' }, false), 'You’re offline');
  assert.equal(said(READY, false), 'You’re offline');
  assert.equal(said({ kind: 'closed' }), 'Can’t reach your computer');
  assert.equal(said({ kind: 'stopped' }), 'Kage is not running');
  assert.equal(said({ kind: 'hub-down' }), 'Kage is not running');
  assert.equal(said({ kind: 'failed', status: 500 }), 'Kage has a problem');
});

test('no phone line asks the person to quit an app on this screen or to press a button it lacks', () => {
  const all: Health[] = [{ kind: 'closed' }, { kind: 'stopped' }, { kind: 'hub-down' }, { kind: 'signed-out' }, { kind: 'failed', status: 500 }];
  for (const health of all) {
    const link = phoneLink(health, true);
    assert.ok(link, health.kind);
    assert.doesNotMatch(`${link.title} ${link.line}`, /quit|browser page|press check|start kage/i);
  }
});

test('a proxy that finds no Kage behind it reads as stopped, not as an unknown failure', () => {
  assert.deepEqual(readHealth(502, null), { kind: 'stopped' });
  assert.deepEqual(readHealth(504, null), { kind: 'stopped' });
});
