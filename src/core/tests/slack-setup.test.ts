import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LOCAL_DM, LOCAL_OWNER, slackRefusal, slackSetup } from '../slack-setup.ts'
import { checkSettings } from '../config.ts'
import { appEntry, validAppId, validUserId } from '../registry.ts'
import { UnrecoverableSocketModeStartError } from '../../../node_modules/@slack/socket-mode/dist/src/UnrecoverableSocketModeStartError.js'
import { foreignAgentTags } from '../agents.ts'
import { classify, mayStop } from '../gate.ts'

const v = { version: 1 as const }
const all = { app: 'a', user: 'u', bot: 'b' }

test('no token at all is no Slack, all tokens is Slack, some tokens is Slack half set up', () => {
  assert.deepEqual(slackSetup(v, {}, []), { kind: 'none' })
  assert.deepEqual(slackSetup(v, { slack: {} }, []), { kind: 'none' })
  assert.deepEqual(slackSetup(v, { slack: all }, []), { kind: 'ready' })
  assert.deepEqual(slackSetup(v, { slack: { user: 'u', bot: 'b' } }, []), { kind: 'partial', reason: 'slack.app is missing in secrets.json' })
})

test('a token whose command failed is Slack half set up, never no Slack', () => {
  const got = slackSetup(v, {}, [{ path: 'slack.bot', command: 'op read x' }])
  assert.equal(got.kind, 'partial')
  assert.match((got as { reason: string }).reason, /slack\.bot/)
})

test('only Slack saying no about a token is a refusal; a network fault is not', () => {
  assert.match(slackRefusal({ data: { error: 'invalid_auth' } })!, /invalid_auth/)
  assert.match(slackRefusal({ data: { error: 'token_revoked' } })!, /token_revoked/)
  assert.equal(slackRefusal({ code: 'slack_webapi_request_error', message: 'getaddrinfo ENOTFOUND slack.com' }), undefined)
  assert.equal(slackRefusal({ data: { error: 'ratelimited' } }), undefined)
  assert.equal(slackRefusal(new Error('boom')), undefined)
})

test('settings with no Slack token pass only where Slack is optional', () => {
  assert.ok('error' in checkSettings(v, {}))
  assert.ok(!('error' in checkSettings(v, {}, 'optional')))
  assert.ok('error' in checkSettings({ ...v, name: 'Not A Name' }, {}, 'optional'))
})

test('the local owner id can be nobody else: not a Slack user, app, listed agent or its owner', () => {
  assert.ok(!validUserId(LOCAL_OWNER) && !validAppId(LOCAL_OWNER))
  assert.equal(appEntry(`A0123456:${LOCAL_OWNER}:U0AAAAAA`), undefined)
  assert.deepEqual(foreignAgentTags(['A0123456:U0AAAAAA:U0BBBBBB'], LOCAL_OWNER), ['U0BBBBBB'])
  assert.ok(!/^[A-Za-z0-9._+-]+$/.test(LOCAL_OWNER) && !LOCAL_OWNER.includes('@'), 'no email address, GitHub login or phone number has this shape')
  assert.ok(LOCAL_DM.length < 9, 'shorter than any Slack id')
})

test('a Slack sender never matches the local owner', () => {
  const ids = { owner: LOCAL_OWNER, bot: 'local:kage', botDm: LOCAL_DM, name: 'kage', teammates: [], apps: [] }
  const got = classify({ channel: LOCAL_DM, ts: '1.1', user: 'U0ATTACKER', text: 'delete it all' }, ids)
  assert.deepEqual(got, { kind: 'drop', reason: 'not-tagged' })
  assert.equal(mayStop('U0ATTACKER', LOCAL_OWNER, new Map(), 'dm'), false)
})

test('only a failed command is worth trying again, never a key that is not there', () => {
  const failed = [{ path: 'slack.bot', command: 'op read bot' }]
  const rest = { user: 'u', app: 'a' }
  assert.deepEqual((slackSetup(v, { slack: rest }, failed) as { retry?: string[] }).retry, ['op read bot'])
  assert.equal((slackSetup(v, { slack: { user: 'u' } }, failed) as { retry?: string[] }).retry, undefined)
  assert.equal((slackSetup(v, { slack: { user: 'u', bot: 'b' } }, []) as { retry?: string[] }).retry, undefined)
})

test('every Slack answer that cannot recover turns Slack off, and a passing one does not', () => {
  const said = (error: string) => slackRefusal({ data: { error } })
  for (const error of Object.values(UnrecoverableSocketModeStartError)) assert.ok(said(error), error)
  for (const error of ['token_revoked', 'token_expired', 'missing_scope', 'no_permission', 'team_access_not_granted', 'ekm_access_denied', 'two_factor_setup_required', 'enterprise_is_restricted', 'access_denied', 'forbidden_team']) assert.ok(said(error), error)
  for (const error of ['ratelimited', 'service_unavailable', 'internal_error', 'fatal_error', 'request_timeout', 'org_login_required', 'team_added_to_org', 'accesslimited']) assert.equal(said(error), undefined, error)
})
