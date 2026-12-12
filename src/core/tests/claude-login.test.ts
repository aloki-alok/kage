import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loginFromStatus, loginLine, loginWarning, type ClaudeLogin } from '../claude-login.ts'

const DAY = 86_400_000
const now = Date.parse('2026-12-13T08:00:00Z')

test('a token Kage saved lasts a year from the day it was saved, because Claude reports no end date for it', () => {
  const fresh: ClaudeLogin = { kind: 'token', savedAt: now - 10 * DAY }
  assert.equal(loginWarning(fresh, now), undefined)
  assert.equal(loginLine(fresh, now).kind, 'ok')
  assert.match(loginLine(fresh, now).text, /Kage's own Claude login ends on 2027-12-03/)
})

test('14 days before a token ends, the doctor and the daily note warn and name the fix', () => {
  const late: ClaudeLogin = { kind: 'token', savedAt: now - 352 * DAY }
  assert.match(loginWarning(late, now)!, /Kage's own Claude login ends on 2026-12-26, in 13 days\. Run claude setup-token, then kage login/)
  assert.equal(loginLine(late, now).kind, 'note')
  assert.equal(loginWarning({ kind: 'token', savedAt: now - 350 * DAY }, now), undefined)
})

test('an ended token fails the doctor', () => {
  const ended: ClaudeLogin = { kind: 'token', savedAt: now - 366 * DAY }
  assert.match(loginWarning(ended, now)!, /ended on 2026-12-12/)
  assert.equal(loginLine(ended, now).kind, 'fail')
})

test('a token saved before Kage counted the year gets a note to save it again in the doctor and the daily note, never a guess at its end', () => {
  const unknown: ClaudeLogin = { kind: 'token' }
  assert.match(loginWarning(unknown, now) ?? '', /cannot warn before it ends\. Run claude setup-token, then kage login/)
  assert.equal(loginLine(unknown, now).kind, 'note')
  assert.equal(loginLine(unknown, now).text, loginWarning(unknown, now))
})

test("the owner's own /login uses the end date Claude reports, and its fix is to sign in again", () => {
  const login = loginFromStatus(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', loginExpiresAt: '2026-12-20T16:00:00.000Z' }))!
  assert.deepEqual(login, { kind: 'login', endsAt: Date.parse('2026-12-20T16:00:00.000Z') })
  assert.match(loginWarning(login, now)!, /your Claude login ends on 2026-12-20, in 8 days\. Run claude auth login/)
})

test('a login with no end date is fine, and a signed-out Claude fails with the fix', () => {
  assert.deepEqual(loginFromStatus(JSON.stringify({ loggedIn: true, loginExpiresAt: null })), { kind: 'login' })
  assert.equal(loginLine({ kind: 'login' }, now).kind, 'ok')
  const out = loginFromStatus(JSON.stringify({ loggedIn: false }))!
  assert.deepEqual(out, { kind: 'signed-out' })
  assert.equal(loginLine(out, now).kind, 'fail')
  assert.match(loginWarning(out, now)!, /kage login/)
})

test('a status Kage cannot read decides nothing', () => {
  assert.equal(loginFromStatus('not json'), undefined)
  assert.equal(loginFromStatus('null'), undefined)
  assert.equal(loginFromStatus('{"loggedIn":"yes"}'), undefined)
})
