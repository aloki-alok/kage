import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSheetMotion } from '../sheet-motion.ts';
import { springAt, throwsShut } from '../spring.ts';
import { dragStart } from '../sheet-gesture.ts';

function setup({ height = 400, still = false } = {}) {
  let time = 0, queued: (() => void) | undefined, closed = 0, y = Number.NaN;
  const fades: boolean[] = [];
  const motion = createSheetMotion({
    height: () => height, now: () => time, paint: next => { y = next; }, closed: () => closed++, still: () => still, fade: (shown, then) => { fades.push(shown); then(); },
    frame: run => { queued = run; return () => { if (queued === run) queued = undefined; }; },
  });
  const run = (ms: number) => {
    for (let passed = 0; passed < ms && queued; passed += 16) {
      time += 16;
      const next = queued;
      queued = undefined;
      next();
    }
  };
  return { motion, run, fades, y: () => y, closed: () => closed, pass: (ms: number) => { time += ms; }, moving: () => queued !== undefined };
}

const near = (actual: number, expected: number, by = 1) => assert.ok(Math.abs(actual - expected) <= by, `${actual} is not ${expected}`);

test('the spring starts where it is, keeps the speed given to it, and lands without passing', () => {
  const start = springAt(400, 0, -2000, 0);
  near(start.at, 400);
  near(start.speed, -2000);
  near(springAt(400, 0, 0, 1).at, 0);
  for (let t = 0; t < 1; t += 0.02) assert.ok(springAt(400, 0, 0, t).at >= 0, `passed the end at ${t}`);
});

test('a sheet shuts when it was thrown past half, and not otherwise', () => {
  assert.equal(throwsShut(250, 0, 400), true);
  assert.equal(throwsShut(150, 0, 400), false);
  assert.equal(throwsShut(20, 900, 400), true);
  assert.equal(throwsShut(300, -900, 400), false);
});

test('it rises from the bottom edge to fully open', () => {
  const { motion, run, y, closed, moving } = setup();
  motion.open();
  near(y(), 400);
  run(1000);
  near(y(), 0);
  assert.equal(moving(), false);
  assert.equal(closed(), 0);
});

test('closing reports closed only once it is off the screen', () => {
  const { motion, run, y, closed } = setup();
  motion.open();
  run(1000);
  motion.close();
  run(48);
  assert.equal(closed(), 0);
  run(1000);
  assert.equal(closed(), 1);
  near(y(), 400);
});

test('a sheet caught while closing follows the finger from where it was caught, and can reopen', () => {
  const { motion, run, y, closed, pass } = setup();
  motion.open();
  run(1000);
  motion.close();
  run(96);
  const caughtAt = y();
  assert.ok(caughtAt > 0 && caughtAt < 400);
  motion.grab();
  run(1000);
  near(y(), caughtAt);
  motion.drag(-40);
  near(y(), caughtAt - 40);
  pass(200);
  motion.drag(-caughtAt);
  pass(200);
  motion.release();
  run(1000);
  near(y(), 0);
  assert.equal(closed(), 0);
});

test('above fully open it resists the finger', () => {
  const { motion, run, y } = setup();
  motion.open();
  run(1000);
  motion.grab();
  motion.drag(-100);
  assert.ok(y() < 0 && y() > -60, `${y()}`);
});

test('a flick down shuts it, and the spring carries on at the speed of the finger', () => {
  const { motion, run, y, closed, pass } = setup();
  motion.open();
  run(1000);
  motion.grab();
  pass(16);
  motion.drag(20);
  pass(16);
  motion.drag(40);
  motion.release();
  run(16);
  assert.ok(y() > 40 + 10, `the first frame only reached ${y()}`);
  assert.equal(closed(), 0);
  run(1000);
  assert.equal(closed(), 1);
});

test('a finger that stops before lifting hands over no speed', () => {
  const { motion, run, y, closed, pass } = setup();
  motion.open();
  run(1000);
  motion.grab();
  pass(16);
  motion.drag(60);
  pass(300);
  motion.drag(60);
  motion.release();
  run(1000);
  near(y(), 0);
  assert.equal(closed(), 0);
});

test('with reduced motion it is in place at once', () => {
  const { motion, y, closed } = setup({ still: true });
  motion.open();
  near(y(), 0);
  motion.close();
  assert.equal(closed(), 1);
});

test('a finger drags the sheet from its handle, or down from the top of what it scrolls', () => {
  assert.equal(dragStart(0, 4, false, true), 'wait');
  assert.equal(dragStart(0, 10, false, true), 'drag');
  assert.equal(dragStart(0, 10, false, false), 'leave');
  assert.equal(dragStart(0, -10, false, true), 'leave');
  assert.equal(dragStart(0, -10, true, false), 'drag');
  assert.equal(dragStart(20, 8, true, true), 'leave');
});

test('with reduced motion, a short drag let go goes back without blinking', () => {
  const { motion, y, closed, fades, pass } = setup({ still: true });
  motion.open();
  motion.grab();
  pass(200);
  motion.drag(30);
  pass(200);
  motion.release();
  assert.equal(y(), 0);
  assert.equal(closed(), 0);
  assert.deepEqual(fades, [true]);
});

test('with reduced motion, a long drag let go still shuts the sheet', () => {
  const { motion, closed, pass } = setup({ still: true });
  motion.open();
  motion.grab();
  pass(200);
  motion.drag(300);
  pass(200);
  motion.release();
  assert.equal(closed(), 1);
});

test('with reduced motion, showing a dragged sheet again puts it back in place', () => {
  const { motion, y } = setup({ still: true });
  motion.open();
  motion.grab();
  motion.drag(40);
  motion.show();
  assert.equal(y(), 0);
});
