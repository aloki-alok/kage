import { test } from 'node:test'
import assert from 'node:assert/strict'
import { takeTurns } from '../take-turns.ts'

test('work that arrives just as another ends never goes over the limit', async () => {
  const inTurn = takeTurns(1)
  let now = 0, most = 0
  const work = async () => { most = Math.max(most, ++now); await Promise.resolve(); now-- }
  const first = inTurn(work).then(() => inTurn(work))
  await Promise.all([first, inTurn(work), inTurn(work)])
  assert.deepEqual([now, most], [0, 1])
})
