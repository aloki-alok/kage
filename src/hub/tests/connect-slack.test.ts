import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SLACK_RETURN } from '../../core/oauth.ts'
import { readSettings } from '../../runtime/config-files.ts'
import { connectorSetupRows } from '../config.ts'
import { connectFlow } from '../connect-oauth.ts'
import { slackSignIn } from '../slack-side.ts'

const REDIRECT = 'http://127.0.0.1:8798/oauth/callback'
const PASTED = 'xoxe.xoxp-1-fake-config-token'
const MADE = { ok: true, app_id: 'AFAKE1', app_token: 'xapp-1-fake', credentials: { client_id: '11.22', client_secret: 'made-secret', signing_secret: 'sign', verification_token: 'v' } }
const GRANT = { ok: true, access_token: 'xoxb-fake', authed_user: { access_token: 'xoxp-fake' } }
type Call = { method: string; auth: string | null; form: URLSearchParams }

function setup(answers: Record<string, object> = {}, { config = { version: 1 }, apps, saved = {}, ...more }: { config?: object; apps?: string; saved?: object; troubled?: boolean; connected?: (state: 'on' | 'unset') => void } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-slack-')), envFile = join(dir, 'env'), calls: Call[] = [], heard: string[] = []
  writeFileSync(join(dir, 'config.json'), JSON.stringify(config))
  writeFileSync(join(dir, 'secrets.json'), JSON.stringify(saved), { mode: 0o600 })
  if (apps !== undefined) writeFileSync(join(dir, 'oauth-apps.json'), apps, { mode: 0o600 })
  const reply: Record<string, object> = { 'apps.manifest.create': MADE, 'auth.test': { ok: true, team_id: 'TFAKE1' }, 'oauth.v2.access': GRANT, ...answers }
  const fake: typeof fetch = async (url, init) => {
    const method = String(url).split('/').at(-1)!
    calls.push({ method, auth: new Headers(init?.headers).get('authorization'), form: new URLSearchParams(String(init?.body ?? '')) })
    return new Response(JSON.stringify(reply[method]), { headers: { 'x-oauth-scopes': '' } })
  }
  const flow = connectFlow({ envFile, fetch: fake, connected: (c, state) => { heard.push(c); more.connected?.(state) }, troubled: () => more.troubled ?? false })
  const sent = (method: string) => calls.filter(c => c.method === method)
  return { dir, envFile, flow, sent, heard, apps: join(dir, 'oauth-apps.json'), secrets: () => JSON.parse(readFileSync(join(dir, 'secrets.json'), 'utf8')), row: () => connectorSetupRows(envFile, readSettings(envFile)).find(r => r.name === 'slack')! }
}
const linkOf = (r: unknown) => { assert.ok(r && typeof r === 'object' && 'url' in r, JSON.stringify(r)); return new URL(String(r.url)) }
const why = (r: unknown) => { assert.ok(r && typeof r === 'object' && 'refused' in r, JSON.stringify(r)); return String(r.refused) }

test('one pasted token and one Allow connect Slack with all three keys', async () => {
  const s = setup()
  const link = linkOf(await s.flow.start('slack', REDIRECT, PASTED))
  const [made] = s.sent('apps.manifest.create')
  assert.equal(made!.auth, `Bearer ${PASTED}`)
  assert.equal(made!.form.get('generate_app_token'), 'true')
  assert.deepEqual(JSON.parse(made!.form.get('manifest')!).oauth_config.redirect_urls, [SLACK_RETURN])
  assert.deepEqual([link.searchParams.get('client_id'), link.searchParams.get('redirect_uri'), link.searchParams.get('team')], ['11.22', SLACK_RETURN, 'TFAKE1'])
  assert.match(link.searchParams.get('state')!, /^8798-[0-9a-f]{48}$/)
  assert.deepEqual(await s.flow.finish({ state: link.searchParams.get('state')!, code: 'c' }), { connector: 'slack', state: 'on' })
  const [swap] = s.sent('oauth.v2.access')
  assert.deepEqual([swap!.form.get('client_id'), swap!.form.get('client_secret'), swap!.form.get('redirect_uri')], ['11.22', 'made-secret', SLACK_RETURN])
  assert.deepEqual(s.secrets().slack, { app: 'xapp-1-fake', bot: 'xoxb-fake', user: 'xoxp-fake' })
  assert.equal(s.row().state, 'on')
  assert.deepEqual(s.heard, ['slack'])
})

test('the pasted token is never written down, and the app keys are private', async () => {
  const s = setup()
  const link = linkOf(await s.flow.start('slack', REDIRECT, PASTED))
  await s.flow.finish({ state: link.searchParams.get('state')!, code: 'c' })
  for (const f of ['config.json', 'secrets.json', 'oauth-apps.json']) assert.ok(!readFileSync(join(s.dir, f), 'utf8').includes(PASTED), f)
  assert.equal(statSync(s.apps).mode & 0o777, 0o600)
})

test('the settings Kage watches do not change before Allow, so it does not restart and forget the sign-in', async () => {
  const s = setup()
  linkOf(await s.flow.start('slack', REDIRECT, PASTED))
  assert.deepEqual(s.secrets(), {})
})

test('coming back after a restart or a decline uses the app already made, with no second token', async () => {
  const s = setup()
  const first = linkOf(await s.flow.start('slack', REDIRECT, PASTED))
  assert.match(why(await s.flow.finish({ state: first.searchParams.get('state')!, error: 'access_denied' })), /declined/)
  const again = linkOf(await s.flow.start('slack', REDIRECT))
  assert.equal(again.searchParams.get('client_id'), '11.22')
  assert.equal(s.sent('apps.manifest.create').length, 1)
  await s.flow.finish({ state: again.searchParams.get('state')!, code: 'c' })
  assert.equal(s.secrets().slack.app, 'xapp-1-fake')
})

test('a second press while Slack makes the app does not make two', async () => {
  const s = setup()
  const [one, two] = await Promise.all([s.flow.start('slack', REDIRECT, PASTED), s.flow.start('slack', REDIRECT, PASTED)])
  linkOf(one)
  assert.match(why(two), /still making/)
  assert.equal(s.sent('apps.manifest.create').length, 1)
})

test('a Google app in the same file stays', async () => {
  const s = setup({}, { apps: JSON.stringify({ google: { clientId: 'g', clientSecret: 'gs' } }) })
  linkOf(await s.flow.start('slack', REDIRECT, PASTED))
  assert.deepEqual(JSON.parse(readFileSync(s.apps, 'utf8')).google, { clientId: 'g', clientSecret: 'gs' })
})

test('a file of sign-in apps that Kage cannot read is left as it is', async () => {
  const s = setup({}, { apps: '{broken' })
  assert.match(why(await s.flow.start('slack', REDIRECT, PASTED)), /oauth-apps\.json/)
  assert.equal(readFileSync(s.apps, 'utf8'), '{broken')
  assert.equal(s.sent('apps.manifest.create').length, 0)
})

for (const [name, pasted, said] of [
  ['the refresh token', 'xoxe-1-fake-refresh', /Access Token/],
  ['a bot token', 'xoxb-1-fake', /starts with xoxe\.xoxp-/],
  ['two words', `${PASTED} x`, /starts with xoxe\.xoxp-/],
] as const) test(`${name} is refused before Slack is asked`, async () => {
  const s = setup()
  assert.match(why(await s.flow.start('slack', REDIRECT, pasted)), said)
  assert.equal(s.sent('apps.manifest.create').length, 0)
})

for (const [error, said] of [
  ['token_expired', /12 hours/], ['invalid_auth', /12 hours/], ['access_denied', /admin/], ['some_new_error', /some_new_error/],
] as const) test(`Slack answers ${error}: the person reads what to do, and nothing is saved`, async () => {
  const s = setup({ 'apps.manifest.create': { ok: false, error } })
  assert.match(why(await s.flow.start('slack', REDIRECT, PASTED)), said)
  assert.equal(existsSync(s.apps), false)
})

test('an app without its app-level key is not kept, because Kage could never hear Slack through it', async () => {
  const s = setup({ 'apps.manifest.create': { ...MADE, app_token: undefined } })
  assert.match(why(await s.flow.start('slack', REDIRECT, PASTED)), /Use my own app/)
  assert.equal(existsSync(s.apps), false)
})

test('Slack over HTTP needs a public address, so the one-token way says to use your own app', async () => {
  const s = setup({}, { config: { version: 1, slack: { transport: 'http', publicUrl: 'https://hub.example.test/slack' } } })
  assert.match(why(await s.flow.start('slack', REDIRECT, PASTED)), /Use my own app/)
  assert.equal(s.sent('apps.manifest.create').length, 0)
})

test('until Kage restarts by itself, a new Slack is waiting and not in trouble', async () => {
  const s = setup(), booted = readSettings(s.envFile)
  const link = linkOf(await s.flow.start('slack', REDIRECT, PASTED))
  await s.flow.finish({ state: link.searchParams.get('state')!, code: 'c' })
  const row = (off: { trouble?: string }) => { const slack = slackSignIn(off, () => {}); return connectorSetupRows(s.envFile, { ...booted, trouble: slack.atStart }, slack.trouble()).find(r => r.name === 'slack')!.state }
  assert.equal(row({}), 'waiting')
  assert.equal(row({ trouble: 'Slack refused the bot token.' }), 'trouble')
})

const KEYS = { app: 'xapp-1-fake', bot: 'xoxb-fake', user: 'xoxp-fake' }
const MADE_APP = JSON.stringify({ slack: { clientId: '11.22', clientSecret: 'made-secret', appToken: 'xapp-1-fake' } })

test('signing in again to a Slack in trouble restarts Kage, even when Slack gives back the same keys', async () => {
  const restarts: string[] = [], slack = slackSignIn({ trouble: 'Slack refused the bot token.' }, () => restarts.push('restart'))
  const s = setup({}, { saved: { slack: KEYS }, apps: MADE_APP, troubled: true, connected: state => slack.done(state) }), booted = { ...readSettings(s.envFile), trouble: slack.atStart }
  const row = () => connectorSetupRows(s.envFile, booted, slack.trouble()).find(r => r.name === 'slack')!.state
  assert.equal(row(), 'trouble')
  const link = linkOf(await s.flow.start('slack', REDIRECT))
  await s.flow.finish({ state: link.searchParams.get('state')!, code: 'c' })
  assert.deepEqual(s.secrets().slack, KEYS)
  assert.deepEqual([row(), restarts], ['waiting', ['restart']])
})

test('a sign-in that still lacks a key leaves Slack in trouble and does not restart', () => {
  const restarts: string[] = [], slack = slackSignIn({ trouble: 'the app token is missing' }, () => restarts.push('restart'))
  slack.done('unset')
  assert.deepEqual([slack.trouble(), restarts], [{ slack: 'the app token is missing' }, []])
})

test('pressing Open Slack twice leaves both tabs working, until one of them is used', async () => {
  const s = setup({}, { apps: MADE_APP })
  const states = [linkOf(await s.flow.start('slack', REDIRECT)), linkOf(await s.flow.start('slack', REDIRECT))].map(l => l.searchParams.get('state')!)
  assert.deepEqual(await s.flow.finish({ state: states[0]!, code: 'c' }), { connector: 'slack', state: 'on' })
  assert.match(why(await s.flow.finish({ state: states[1]!, code: 'c' })), /no sign-in waiting/)
})
