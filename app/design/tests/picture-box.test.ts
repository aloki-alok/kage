import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pictureBox } from '../picture-box.ts'

test('a small picture keeps its own size and is never blown up', () => {
  assert.deepEqual(pictureBox({ width: 400, height: 300 }, 720, 560), { width: 400, height: 300, cropped: false })
})

test('a wide picture shrinks to the column and keeps its shape', () => {
  assert.deepEqual(pictureBox({ width: 4000, height: 1000 }, 720, 560), { width: 720, height: 180, cropped: false })
})

test('a tall screenshot keeps its width and shows its top, marked as cropped', () => {
  assert.deepEqual(pictureBox({ width: 1200, height: 6000 }, 720, 560), { width: 720, height: 560, cropped: true })
})

test('a picture with no usable size gets no box', () => {
  assert.equal(pictureBox({ width: 0, height: 300 }, 720, 560), undefined)
  assert.equal(pictureBox(undefined, 720, 560), undefined)
})
