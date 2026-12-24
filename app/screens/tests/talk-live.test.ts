import { test } from 'node:test'
import assert from 'node:assert/strict'
import { liveAt } from '../talk-live.ts'

test('a call starts to count when it leaves connecting, and keeps that time', () => {
  assert.equal(liveAt({ phase: 'connecting' }, {}, 5), undefined)
  assert.equal(liveAt({ phase: 'connecting' }, { phase: 'connecting' }, 5), undefined)
  assert.equal(liveAt({ phase: 'connecting' }, { phase: 'listening' }, 5), 5)
  assert.equal(liveAt({ phase: 'listening', live: 5 }, { phase: 'speaking' }, 9), 5)
})
