import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { authorizeUrl, callbackVerdict, grantFrom, OAUTH_SCOPES, pkceChallenge, unsupportedReason } from '../oauth.ts'

const REDIRECT = 'http://127.0.0.1:8798/oauth/callback'

describe('the sign-in link', () => {
  test('google asks for the sign-in, Gmail read and Calendar read scopes and nothing else', () => {
    const url = new URL(authorizeUrl({ provider: 'google', clientId: 'cid', redirect: REDIRECT, state: 's1', challenge: 'c1' }))
    assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth')
    assert.deepEqual(url.searchParams.get('scope')!.split(' ').sort(), [...OAUTH_SCOPES.google].sort())
    assert.deepEqual(OAUTH_SCOPES.google.filter(s => /gmail|calendar/.test(s)).sort(), ['https://www.googleapis.com/auth/calendar.readonly', 'https://www.googleapis.com/auth/gmail.readonly'])
    assert.deepEqual([url.searchParams.get('client_id'), url.searchParams.get('redirect_uri'), url.searchParams.get('state'), url.searchParams.get('code_challenge'), url.searchParams.get('code_challenge_method'), url.searchParams.get('access_type')], ['cid', REDIRECT, 's1', 'c1', 'S256', 'offline'])
  })

  test('the challenge is the S256 of the verifier', () => {
    assert.equal(pkceChallenge('verifier-1'), createHash('sha256').update('verifier-1').digest('base64url'))
  })

  test('slack asks for the bot and user scopes the manifest uses, with a state and no challenge', () => {
    const url = new URL(authorizeUrl({ provider: 'slack', clientId: 'cid', redirect: REDIRECT, state: 's1', challenge: 'c1' }))
    assert.equal(url.searchParams.get('code_challenge'), null)
    assert.ok(url.searchParams.get('scope')!.includes('chat:write'))
    assert.ok(url.searchParams.get('user_scope')!.includes('search:read'))
    assert.equal(url.searchParams.get('state'), 's1')
  })
})

describe('what comes back to the redirect', () => {
  const pending = { provider: 'google' as const, state: 's1' }

  test('a matching state with a code gives the code', () => {
    assert.deepEqual(callbackVerdict(pending, { state: 's1', code: 'abc' }), { code: 'abc' })
  })

  test('a wrong or missing state is refused', () => {
    for (const p of [{ state: 'other', code: 'abc' }, { code: 'abc' }]) assert.deepEqual(callbackVerdict(pending, p), { refused: 'This sign-in did not start in Kage, so Kage ignored it.' })
  })

  test('a declined consent says so in plain words, and an odd error code is reduced to safe letters', () => {
    assert.deepEqual(callbackVerdict(pending, { state: 's1', error: 'access_denied' }), { refused: 'You declined the request, so nothing was connected.' })
    assert.deepEqual(callbackVerdict(pending, { state: 's1', error: '<b>x</b> bad' }), { refused: 'google refused the sign-in (bxbbad).' })
  })

  test('no code and no error is refused', () => {
    assert.deepEqual(callbackVerdict(pending, { state: 's1' }), { refused: 'google sent no code, so nothing was connected.' })
  })
})

describe('what each provider hands back', () => {
  test('google needs every scope Kage asked for, so a ticked-off box refuses the grant', () => {
    const scope = OAUTH_SCOPES.google.join(' ')
    assert.deepEqual(grantFrom('google', { access_token: 'a', refresh_token: 'r', scope }), { secrets: { google: { access: 'a', refresh: 'r' } } })
    const partial = grantFrom('google', { access_token: 'a', refresh_token: 'r', scope: 'openid email' })
    assert.ok('refused' in partial && /Gmail and Calendar/.test(partial.refused))
  })

  test('slack gives a bot and a user token, and a not-ok answer is refused with its code', () => {
    assert.deepEqual(grantFrom('slack', { ok: true, access_token: 'xb', authed_user: { access_token: 'xu' } }), { secrets: { slack: { bot: 'xb', user: 'xu' } } })
    assert.deepEqual(grantFrom('slack', { ok: false, error: 'invalid_code' }), { refused: 'slack refused the sign-in (invalid_code).' })
  })

  test('github gives one token', () => {
    assert.deepEqual(grantFrom('github', { access_token: 'gh1' }), { secrets: { githubToken: 'gh1' } })
    assert.deepEqual(grantFrom('github', { error: 'bad_verification_code' }), { refused: 'github refused the sign-in (bad_verification_code).' })
  })
})

test('connectors with no sign-in say why', () => {
  assert.match(unsupportedReason('whatsapp')!, /QR code/)
  assert.equal(unsupportedReason('google'), undefined)
})
