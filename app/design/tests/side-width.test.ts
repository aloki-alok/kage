import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dragSide, readSide, toggleSide, writeSide, endDrag } from '../side-width.ts'

const open = { width: 300, collapsed: false }

test('dragging the edge sets the width between 240 and 400', () => {
  assert.deepEqual(dragSide(330, open), { width: 330, collapsed: false })
  assert.deepEqual(dragSide(520, open), { width: 400, collapsed: false })
  assert.deepEqual(dragSide(200, open), { width: 240, collapsed: false })
  assert.deepEqual(dragSide(331.6, open), { width: 332, collapsed: false })
})

test('dragging past 180 collapses the list and remembers the width it had', () => {
  assert.deepEqual(dragSide(179, { width: 360, collapsed: false }), { width: 360, collapsed: true })
  assert.deepEqual(dragSide(-40, open), { width: 300, collapsed: true })
})

test('a collapsed list stays shut until it is dragged out past 180, then opens at least 240 wide', () => {
  const shut = { width: 360, collapsed: true }
  assert.deepEqual(dragSide(120, shut), shut)
  assert.deepEqual(dragSide(190, shut), { width: 240, collapsed: false })
  assert.deepEqual(dragSide(380, shut), { width: 380, collapsed: false })
})

test('the shortcut flips the list and keeps its width', () => {
  assert.deepEqual(toggleSide(open), { width: 300, collapsed: true })
  assert.deepEqual(toggleSide({ width: 300, collapsed: true }), open)
})

test('the saved width survives a reload, and anything unreadable falls back to 296 open', () => {
  assert.deepEqual(readSide(writeSide({ width: 344, collapsed: true })), { width: 344, collapsed: true })
  assert.deepEqual(readSide(writeSide(open)), open)
  for (const bad of [undefined, '', 'wide', '{"width":"big"}', '{"width":9000,"collapsed":false}', 'null', '[]']) assert.deepEqual(readSide(bad), bad === '{"width":9000,"collapsed":false}' ? { width: 400, collapsed: false } : { width: 296, collapsed: false }, String(bad))
})

test('the width is always even, so anything centered in the list lands on whole pixels', () => {
  for (const x of [241, 333, 335.2, 399]) assert.equal(dragSide(x, open).width % 2, 0, String(x))
  assert.equal(readSide(writeSide({ width: 333, collapsed: false })).width % 2, 0)
})

test('a cancelled drag puts the list back where the drag started', () => {
  const from = { width: 300, collapsed: false }
  assert.deepEqual(endDrag(360, from, false), from)
  assert.deepEqual(endDrag(360, from, true), { width: 360, collapsed: false })
})
