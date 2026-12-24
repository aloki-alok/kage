import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstOffer, offerTaken, readFacts } from '../first-offer.ts';

const GB = 1e9;

test('a nearly full disk is the first thing Kage speaks about, and the job says to delete nothing', () => {
  const offer = firstOffer({ freeBytes: 17.9 * GB, totalBytes: 494 * GB, upDays: 40 });
  assert.equal(offer.line, 'You have 17 GB left on this computer.');
  assert.match(offer.task ?? '', /Delete nothing/);
});

test('under a tenth of the disk is little space, whatever the size', () => {
  assert.match(firstOffer({ freeBytes: 45 * GB, totalBytes: 494 * GB }).line, /45 GB left/);
  assert.equal(firstOffer({ freeBytes: 60 * GB, totalBytes: 494 * GB }).task, undefined);
});

test('under 25 GB is little space too, unless half of a small disk is still free', () => {
  assert.match(firstOffer({ freeBytes: 20 * GB, totalBytes: 128 * GB }).line, /20 GB left/);
  assert.equal(firstOffer({ freeBytes: 26 * GB, totalBytes: 128 * GB }).task, undefined);
  assert.equal(firstOffer({ freeBytes: 20 * GB, totalBytes: 32 * GB }).task, undefined);
});

test('a disk with less than one gigabyte is not called zero', () => {
  assert.equal(firstOffer({ freeBytes: 0.4 * GB, totalBytes: 494 * GB }).line, 'You have less than 1 GB left on this computer.');
});

test('with enough space, two weeks without a restart comes next', () => {
  const roomy = { freeBytes: 300 * GB, totalBytes: 494 * GB };
  assert.equal(firstOffer({ ...roomy, upDays: 23 }).line, 'You last restarted this computer 23 days ago.');
  assert.match(firstOffer({ ...roomy, upDays: 23 }).task ?? '', /Change nothing/);
  assert.match(firstOffer({ ...roomy, upDays: 14 }).line, /14 days ago/);
  assert.equal(firstOffer({ ...roomy, upDays: 13 }).task, undefined);
});

test('when nothing stands out, or nothing could be read, Kage asks and offers no job', () => {
  for (const facts of [undefined, {}, { freeBytes: 5 * GB }, { freeBytes: 300 * GB, totalBytes: 494 * GB, upDays: 1 }]) {
    const offer = firstOffer(facts);
    assert.equal(offer.line, 'What do you keep putting off?');
    assert.equal(offer.task, undefined);
  }
});

test('the facts are read as numbers, and anything else is left out', () => {
  assert.deepEqual(readFacts(200, { freeBytes: 5, totalBytes: 9, upDays: 2 }), { freeBytes: 5, totalBytes: 9, upDays: 2 });
  assert.deepEqual(readFacts(200, { freeBytes: '5', totalBytes: -1, upDays: 0 }), { upDays: 0 });
  assert.deepEqual(readFacts(503, { freeBytes: 5 }), {});
});

test('Return takes the offer only when it was on screen long enough to read and the key is not held', () => {
  assert.equal(offerTaken({ shownAt: 1000, now: 2000, held: false }), true);
  assert.equal(offerTaken({ shownAt: 1000, now: 1999, held: false }), false);
  assert.equal(offerTaken({ shownAt: 1000, now: 9000, held: true }), false);
  assert.equal(offerTaken({ shownAt: undefined, now: 9000, held: false }), false);
});
