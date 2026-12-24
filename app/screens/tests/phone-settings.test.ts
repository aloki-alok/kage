import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSettings } from '../../hub-client/settings.ts';
import { computerRows, phoneSections, setOnComputer } from '../phone-settings.ts';
import { isSection } from '../settings-sections.ts';

const view = readSettings({ owner: { name: 'Sam', channel: 'app' }, kage: { name: 'kage' }, talk: { on: true } })
const values = Object.fromEntries(computerRows(view, { state: 'Working', trouble: false }).map(r => [r.label, r.value]));

test('a phone changes its alerts, voice and look, and nothing else', () => {
  assert.deepEqual(phoneSections(true).map(s => s.id), ['alerts', 'voice', 'look']);
  assert.deepEqual(phoneSections(false).map(s => s.id), ['alerts', 'look']);
  assert.deepEqual(['you', 'kage', 'work', 'alerts', 'voice', 'look'].filter(id => isSection(id) && setOnComputer(id)), ['you', 'kage', 'work']);
});

const labels = (body: unknown) => computerRows(readSettings(body), { state: 'Working', trouble: false }).map(r => r.label)
const SHORT = ['Claude Code', 'Your name', 'Your phone', "Kage's name", 'Questions go to', 'Away']

test('the phone lists a short set chosen by hand, as words a person would say', () => {
  assert.deepEqual(values, { 'Claude Code': 'Working', 'Your name': 'Sam', 'Your phone': 'Not set', "Kage's name": 'Kage', 'Questions go to': 'This app', Away: 'Off' })
})

test('a new option or fact on the computer never appears on the phone by itself', () => {
  assert.deepEqual(labels({ talk: { on: true }, options: [{ key: 'new', group: 'work', label: 'Telnyx public key', kind: 'text', value: 'x' }], profile: [{ key: 'city', label: 'City', value: 'Pune', source: 'a chat' }] }), SHORT)
})

test('talk that is off is said, because the phone then has no Voice row', () => {
  assert.deepEqual(labels({ talk: { on: false } }), [...SHORT, 'Talk out loud'])
})

test('a chosen name is shown as typed, and Claude in trouble says so', () => {
  const named = computerRows(readSettings({ kage: { name: 'shadowfax' } }), { state: 'Signed out', trouble: true })
  assert.equal(named.find(r => r.id === 'kage')?.value, 'shadowfax')
  assert.deepEqual(named[0], { id: 'claude', label: 'Claude Code', value: 'Signed out', trouble: true })
})
