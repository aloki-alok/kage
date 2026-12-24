import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phoneMay } from '../../../src/core/phone-actions.ts';
import { phoneVerbs } from '../phone-limits.ts';
import type { ManageVerb } from '../manage.ts';

const THREAD: ManageVerb[] = ['rename', 'pin', 'unpin', 'mute', 'unmute', 'archive', 'restore', 'delete'];
const JOB: ManageVerb[] = ['run', 'pause', 'resume'];

test('the menu on a phone holds exactly the verbs a phone may use', () => {
  const thread = THREAD.filter(action => phoneMay({ kind: 'act', action: 'thread' }, { key: 'mac:1', action }).ok);
  const job = JOB.filter(action => phoneMay({ kind: 'act', action: 'job' }, { id: 'j1', action }).ok);
  assert.deepEqual(phoneVerbs(THREAD), thread);
  assert.deepEqual(phoneVerbs(JOB), job);
});
