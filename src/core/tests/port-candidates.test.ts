import { test } from 'node:test'
import assert from 'node:assert/strict'
import { portCandidates } from '../port-candidates.ts'

const wanted = { first: 8799, spareFrom: 8850, spares: 3, reserved: new Set([8444, 8851]) }

test('the remembered port comes first, then the first choice, the spares and any free one', () => {
  assert.deepEqual(portCandidates({ ...wanted, remembered: 8900 }), [8900, 8799, 8850, 8852, 0])
})

test('a port is tried once, and a reserved one never, also when it was remembered', () => {
  assert.deepEqual(portCandidates({ ...wanted, remembered: 8799 }), [8799, 8850, 8852, 0])
  assert.deepEqual(portCandidates({ ...wanted, remembered: 8444 }), [8799, 8850, 8852, 0])
})
