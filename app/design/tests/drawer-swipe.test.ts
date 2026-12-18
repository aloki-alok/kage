import { test } from 'node:test'
import assert from 'node:assert/strict'
import { drawerShift, swipeCloses, swipeLocks } from '../drawer-swipe.ts'

test('a drag counts as a swipe only once it moves sideways more than it scrolls', () => {
  assert.equal(swipeLocks(-4, 1), undefined)
  assert.equal(swipeLocks(-12, 3), 'swipe')
  assert.equal(swipeLocks(-6, 20), 'scroll')
  assert.equal(swipeLocks(14, 2), 'swipe')
})

test('the drawer follows the finger to the left and never past its open edge', () => {
  assert.equal(drawerShift(-80, 300), -80)
  assert.equal(drawerShift(40, 300), 0)
  assert.equal(drawerShift(-500, 300), -300)
})

test('letting go closes the drawer past a third of its width or on a quick flick', () => {
  assert.equal(swipeCloses(-120, 400, 300), true)
  assert.equal(swipeCloses(-60, 400, 300), false)
  assert.equal(swipeCloses(-60, 100, 300), true)
  assert.equal(swipeCloses(-20, 60, 300), false)
  assert.equal(swipeCloses(80, 100, 300), false)
})
