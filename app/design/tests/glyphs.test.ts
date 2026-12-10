import { test } from 'node:test'
import assert from 'node:assert/strict'
import { GLYPHS, glyphRects, glyphSize, isGlyph } from '../glyphs.ts'

const REFERENCE = ['k', 'needs', 'done', 'failed', 'watch', 'sched', 'channel', 'dm', 'mac', 'mail', 'voice', 'code', 'web', 'meet', 'siri', 'pause', 'plus', 'search', 'bell', 'up', 'back', 'next', 'open', 'panel', 'side', 'updown', 'pen', 'plug', 'pin', 'down', 'gear', 'dots']

test('every glyph from the approved reference is in the table', () => {
  for (const name of REFERENCE) assert.ok(isGlyph(name), name)
})

test('the phone handset is the only glyph that is not a bitmap', () => {
  assert.ok(isGlyph('call'))
  assert.equal(Object.hasOwn(GLYPHS, 'call'), false)
})

test('each bitmap is at most 7 by 7, rectangular, and only has # and .', () => {
  for (const [name, rows] of Object.entries(GLYPHS)) {
    assert.ok(rows.length >= 1 && rows.length <= 7, `${name} height`)
    const width = rows[0]!.length
    assert.ok(width <= 7, `${name} width`)
    for (const row of rows) {
      assert.equal(row.length, width, `${name} is not rectangular`)
      assert.match(row, /^[#.]+$/, name)
    }
    assert.ok(rows.some(row => row.includes('#')), `${name} is empty`)
  }
})

test('glyphRects lists one rect per # at the cell size', () => {
  assert.deepEqual(glyphRects('plus', 2).slice(0, 2), [{ x: 4, y: 0 }, { x: 4, y: 2 }])
  assert.equal(glyphRects('dots', 3).length, 3)
})

test('glyphSize is the bitmap size times the cell, and the handset is a square', () => {
  assert.deepEqual(glyphSize('plus', 2), { width: 10, height: 10 })
  assert.deepEqual(glyphSize('needs', 2), { width: 2, height: 14 })
  assert.deepEqual(glyphSize('call', 2), { width: 15, height: 15 })
})

test('isGlyph refuses an unknown name', () => {
  assert.equal(isGlyph('toString'), false)
  assert.equal(isGlyph('nope'), false)
})
