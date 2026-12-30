import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stopper } from '../stopping.ts';

function setup() {
  const asks: ((ok: boolean) => void)[] = [], timers: (() => void)[] = [], shown: (string | undefined)[] = [];
  const s = stopper({ ask: () => new Promise(done => asks.push(done)), show: key => shown.push(key), later: run => { timers.push(run); } });
  return { s, asks, timers, shown };
}

test('two presses of Stop send one stop, and it shows at once', () => {
  const { s, asks, shown } = setup();
  s.press('a');
  s.press('a');
  assert.equal(asks.length, 1);
  assert.deepEqual(shown, ['a']);
});

test('a stop that failed can be pressed again', async () => {
  const { s, asks, shown } = setup();
  s.press('a');
  asks[0]!(false);
  await new Promise(setImmediate);
  assert.deepEqual(shown, ['a', undefined]);
  s.press('a');
  assert.equal(asks.length, 2);
});

test('a stop that went through shows until the work ends, or until it is clear that the work goes on', async () => {
  const { s, asks, timers, shown } = setup();
  s.press('a');
  asks[0]!(true);
  await new Promise(setImmediate);
  assert.deepEqual(shown, ['a']);
  timers[0]!();
  assert.deepEqual(shown, ['a', undefined]);
  s.press('a');
  s.over('a');
  assert.deepEqual(shown, ['a', undefined, 'a', undefined]);
  timers[0]!();
  assert.equal(shown.length, 4);
});

test('the late answer of one chat does not clear the stop of another', async () => {
  const { s, asks, shown } = setup();
  s.press('a');
  s.press('b');
  asks[0]!(false);
  await new Promise(setImmediate);
  assert.deepEqual(shown, ['a', 'b']);
});
