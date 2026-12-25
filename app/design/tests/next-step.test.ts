import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextStep } from '../next-step.ts';

test('the first press only asks, a second one that comes too fast does nothing, and a later one goes', () => {
  assert.equal(nextStep(undefined, 1_000), 'ask');
  assert.equal(nextStep(1_000, 1_150), 'wait');
  assert.equal(nextStep(1_000, 1_599), 'wait');
  assert.equal(nextStep(1_000, 1_600), 'go');
});
