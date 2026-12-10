import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dragWidth, PANEL, SIDE, savedWidth } from '../resize.ts'

test('the sidebar grows as its right edge is dragged right, and the panel grows as its left edge is dragged left', () => {
  assert.equal(dragWidth(SIDE, 276, 40, 'right'), 316)
  assert.equal(dragWidth(SIDE, 276, -40, 'right'), 236)
  assert.equal(dragWidth(PANEL, 352, -40, 'left'), 392)
  assert.equal(dragWidth(PANEL, 352, 40, 'left'), 312)
})

test('a drag stops at the narrowest and widest size a pane allows', () => {
  assert.equal(dragWidth(SIDE, 276, -500, 'right'), SIDE.min)
  assert.equal(dragWidth(SIDE, 276, 500, 'right'), SIDE.max)
  assert.equal(dragWidth(PANEL, 352, -900, 'left'), PANEL.max)
  assert.equal(dragWidth(PANEL, 352, 900, 'left'), PANEL.min)
})

test('a saved width comes back clamped, and a missing or broken one gives the default', () => {
  assert.equal(savedWidth(SIDE, '300'), 300)
  assert.equal(savedWidth(SIDE, '9000'), SIDE.max)
  assert.equal(savedWidth(SIDE, undefined), SIDE.fallback)
  assert.equal(savedWidth(PANEL, 'wide'), PANEL.fallback)
  assert.equal(savedWidth(PANEL, ''), PANEL.fallback)
  assert.equal(savedWidth(PANEL, ' '), PANEL.fallback)
})

test('a drag never takes the room the chat needs, even below the widest size a pane allows', () => {
  assert.equal(dragWidth(PANEL, 352, -300, 'left', 400), 400)
  assert.equal(dragWidth(SIDE, 276, 200, 'right', 300), 300)
  assert.equal(dragWidth(SIDE, 276, -20, 'right', 300), 256)
  assert.equal(dragWidth(SIDE, 276, 0, 'right', 100), SIDE.min)
})
