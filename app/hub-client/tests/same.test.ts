import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keeping } from '../same.ts'

test('an answer that says the same thing keeps the old object, so nothing redraws', () => {
  const was = [{ id: 'a', preview: 'rm x', at: 1 }]
  assert.equal(keeping([{ id: 'a', preview: 'rm x', at: 1 }])(was), was)
})

test('changed text, a new row or a first answer is taken', () => {
  const was = [{ at: 1, text: 'old' }]
  const edited = [{ at: 1, text: 'new' }], grown = [...was, { at: 2, text: 'more' }]
  assert.equal(keeping(edited)(was), edited)
  assert.equal(keeping(grown)(was), grown)
  assert.equal(keeping(was)(undefined), was)
})
