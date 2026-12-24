import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSettings } from '../../hub-client/settings.ts';
import { computerRows, phoneSections, setOnComputer } from '../phone-settings.ts';
import { isSection } from '../settings-sections.ts';

const view = readSettings({
  owner: { name: 'Sam', channel: 'app' }, kage: { name: 'kage' }, notifications: false,
  profile: [{ key: 'city', label: 'City', value: 'Pune', source: 'a chat' }],
  options: [
    { key: 'a', group: 'work', label: 'Who may ask', kind: 'choice', value: 'teammates' },
    { key: 'b', group: 'claude', label: 'Token', kind: 'secret', saved: true },
    { key: 'c', group: 'privacy', label: 'Updates', kind: 'switch', fallback: true },
    { key: 'd', group: 'limits', label: 'Daily limit', kind: 'number' },
    { key: 'e', group: 'claude', label: 'Other token', kind: 'secret' },
  ],
});
const values = Object.fromEntries(computerRows(view, { state: 'Working', trouble: false }).map(r => [r.label, r.value]));

test('a phone changes its alerts, voice and look, and nothing else', () => {
  assert.deepEqual(phoneSections(true).map(s => s.id), ['alerts', 'voice', 'look']);
  assert.deepEqual(phoneSections(false).map(s => s.id), ['alerts', 'look']);
  assert.deepEqual(['you', 'kage', 'work', 'alerts', 'voice', 'look'].filter(id => isSection(id) && setOnComputer(id)), ['you', 'kage', 'work']);
});

test('what is set on the computer reads as words a person would say', () => {
  assert.equal(values['Your name'], 'Sam');
  assert.equal(values['Your phone'], 'Not set');
  assert.equal(values["Your shadow's name"], 'Kage');
  assert.equal(values['Questions go to'], 'This app');
  assert.equal(values.Notifications, 'Off');
  assert.equal(values['Who may ask'], 'Teammates only');
  assert.equal(values.Token, 'Saved');
  assert.equal('Other token' in values, false);
  assert.equal(values.Updates, 'On');
  assert.equal(values['Daily limit'], 'Not set');
  assert.equal(values.City, 'Pune');
});

test('a chosen name is shown as typed, and Claude in trouble says so', () => {
  const named = computerRows(readSettings({ kage: { name: 'shadowfax' } }), { state: 'Signed out', trouble: true });
  assert.equal(named.find(r => r.id === 'kage')?.value, 'shadowfax');
  assert.deepEqual(named[0], { id: 'claude', label: 'Claude Code', value: 'Signed out', trouble: true });
});
