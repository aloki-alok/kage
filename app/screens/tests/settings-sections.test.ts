import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SECTIONS, isSection } from '../settings-sections.ts';

test('the phone list and the computer tabs name the same sections in the same order', () => {
  assert.deepEqual(SECTIONS.map(s => s.label), ['You', 'Kage', 'Work', 'Alerts', 'Voice', 'Look']);
  assert.ok(isSection('voice'));
  assert.ok(!isSection('toString'));
});
