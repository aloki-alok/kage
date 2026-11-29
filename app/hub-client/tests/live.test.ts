import { test } from 'node:test'
import assert from 'node:assert/strict'
import { troubleOf } from '../live.ts'

test('a streamed answer that carries an error is trouble, with its words, and a good answer is not', () => {
  assert.equal(troubleOf({ type: 'waiting', error: 'Kage is not running' }), 'Kage is not running')
  assert.equal(troubleOf({ type: 'jobs', error: 7 }), 'Kage could not answer')
  assert.equal(troubleOf({ type: 'waiting', rows: [] }), undefined)
  assert.equal(troubleOf(undefined), 'Kage could not answer')
})
