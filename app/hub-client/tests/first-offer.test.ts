import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstOffer } from '../first-offer.ts';

const GB = 1e9;

test('a nearly full disk is the first thing Kage speaks about, and the job says to delete nothing', () => {
  const offer = firstOffer({ freeBytes: 17.9 * GB, totalBytes: 494 * GB, upDays: 40 });
  assert.equal(offer.line, 'You have 17 GB left on this computer.');
  assert.match(offer.task ?? '', /Delete nothing/);
});

test('a small disk is judged by its share, a big one by the space left', () => {
  assert.match(firstOffer({ freeBytes: 24 * GB, totalBytes: 2000 * GB }).line, /24 GB left/);
  assert.match(firstOffer({ freeBytes: 45 * GB, totalBytes: 494 * GB }).line, /45 GB left/);
  assert.equal(firstOffer({ freeBytes: 60 * GB, totalBytes: 128 * GB }).task, undefined);
  assert.equal(firstOffer({ freeBytes: 25 * GB, totalBytes: 32 * GB }).task, undefined);
});

test('a disk with less than one gigabyte is not called zero', () => {
  assert.equal(firstOffer({ freeBytes: 0.4 * GB, totalBytes: 494 * GB }).line, 'You have less than 1 GB left on this computer.');
});

test('with enough space, two weeks without a restart comes next', () => {
  const roomy = { freeBytes: 300 * GB, totalBytes: 494 * GB };
  assert.equal(firstOffer({ ...roomy, upDays: 23 }).line, 'You last restarted this computer 23 days ago.');
  assert.match(firstOffer({ ...roomy, upDays: 23 }).task ?? '', /Change nothing/);
  assert.equal(firstOffer({ ...roomy, upDays: 13 }).task, undefined);
});

test('when nothing stands out, or nothing could be read, Kage asks and offers no job', () => {
  for (const facts of [undefined, {}, { freeBytes: 5 * GB }, { freeBytes: 300 * GB, totalBytes: 494 * GB, upDays: 1 }]) {
    const offer = firstOffer(facts);
    assert.equal(offer.line, 'What do you keep putting off?');
    assert.equal(offer.task, undefined);
  }
});
