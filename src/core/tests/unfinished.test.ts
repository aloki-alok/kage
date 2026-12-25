import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cutLine } from '../unfinished.ts'

test('a failed turn says it did not finish and what to do', () => {
  assert.equal(cutLine('failed', false), 'I did not finish this: the run ended with an error. Send it again. If it fails again, run kage doctor on the computer Kage runs on.')
})

test('a signed-out Claude says where to sign in', () => {
  assert.equal(cutLine('failed', false, 'signed-out'), 'I did not finish this: Claude Code is signed out. Sign in to Claude on the computer Kage runs on (run claude, then /login), then send it again.')
})

test('a refused saved token says to make a new one, never to sign in', () => {
  const line = cutLine('failed', false, 'token-refused')!
  assert.match(line, /^I did not finish this: .*claude setup-token, then kage login.*send it again\.$/)
  assert.doesNotMatch(line, /\/login/)
  assert.doesNotMatch(cutLine('failed', true, 'token-refused')!, /did not|send it again/)
})

test('a turn that had replied never claims it did nothing', () => {
  for (const why of ['failed', 'closed', 'restarted'] as const) {
    assert.match(cutLine(why, true)!, /^The reply above may be incomplete: .*Ask me to check what already ran\.$/)
    assert.doesNotMatch(cutLine(why, true, 'signed-out')!, /did not|send it again/)
  }
})

test('a stop the owner asked for has no error line', () => assert.equal(cutLine('stopped', false), undefined))

test('a message no session read asks to be sent again', () => {
  assert.equal(cutLine('unread', false), 'I did not finish this: Kage restarted before I read it. Send it again.')
})
