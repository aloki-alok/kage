import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cutTurns } from '../cut-turns.ts'

test('a cut-off request is let go after 30 seconds, also when it was asked again in between', () => {
  let at = 0
  const turns = cutTurns(() => at)
  const { asked } = turns.begin('owner', 'open slack')
  at = 29_000
  turns.heard('he was not', 'early', '')
  assert.ok(turns.takeCutOff())
  turns.begin('again', 'open slack', asked)
  at = 31_000
  turns.heard('he was not', 'early', '')
  assert.equal(turns.takeCutOff(), undefined)
})

test('the rest of an answer can be cut off again without turning into a request', () => {
  const turns = cutTurns()
  turns.begin('again')
  assert.doesNotMatch(turns.heard('he was not', 'early', '').prompt, /no task was started/)
  const rest = turns.takeCutOff()
  assert.ok(rest && rest !== 'bye' && rest.words === undefined)
})
