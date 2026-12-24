import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { OAUTH_SCOPES } from '../../core/oauth.ts'
import { readSettings } from '../../runtime/config-files.ts'
import { connectFlow } from '../connect-oauth.ts'
import { connectorSetupRows } from '../config.ts'

const REDIRECT = 'http://127.0.0.1:8798/oauth/callback'
const UNKNOWN = { refused: 'Kage has no sign-in waiting for this page, so this page changed nothing. Kage forgets a sign-in when it restarts, after ten minutes, and once it is used. Go back to Kage. If the account is not connected, press Try again.' }
type Seen = { path: string; form: URLSearchParams; auth?: string }

async function fakeProvider(t: { after: (f: () => void) => void }, answer: (path: string) => object) {
  const seen: Seen[] = []
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', c => { body += c })
    req.on('end', () => {
      seen.push({ path: req.url!, form: new URLSearchParams(body), auth: req.headers.authorization })
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(answer(req.url!)))
    })
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  t.after(() => server.close())
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return { base, seen }
}

function setup(base: string, apps: object = { google: { clientId: 'gid', clientSecret: 'gsecret' }, slack: { clientId: 'sid', clientSecret: 'ssecret' } }, github?: { start: () => Promise<{ url: string }> }, connected?: (p: string) => void, troubled?: (p: string) => boolean) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-oauth-'))
  const envFile = join(dir, 'env')
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1 }))
  writeFileSync(join(dir, 'secrets.json'), JSON.stringify({}), { mode: 0o600 })
  writeFileSync(join(dir, 'oauth-apps.json'), JSON.stringify(apps), { mode: 0o600 })
  const endpoint = (path: string, pkce: boolean) => ({ authorize: `${base}/authorize`, token: `${base}${path}`, pkce })
  const flow = connectFlow({
    envFile, now: () => 1_000_000,
    endpoints: { google: endpoint('/google/token', true), slack: endpoint('/slack/token', false) },
    ...github && { github }, ...connected && { connected }, ...troubled && { troubled },
  })
  const row = (name: string) => connectorSetupRows(envFile, readSettings(envFile)).find(r => r.name === name)!
  return { dir, envFile, flow, row, secretsFile: join(dir, 'secrets.json') }
}

const started = (r: unknown) => { assert.ok(r && typeof r === 'object' && 'url' in r, JSON.stringify(r)); return new URL(String((r as { url: string }).url)) }
const GOOGLE = { access_token: 'g-access-1', refresh_token: 'g-refresh-1', scope: OAUTH_SCOPES.google.join(' ') }

test('sign in with Google: the hub swaps the code for a token, saves it at mode 600, and the connector reads as on', async t => {
  const p = await fakeProvider(t, () => GOOGLE)
  const s = setup(p.base)
  assert.equal(s.row('google').state, 'unset')
  const link = started(s.flow.start('google', REDIRECT))
  const done = await s.flow.finish({ state: link.searchParams.get('state')!, code: 'code-1' })
  assert.deepEqual(done, { connector: 'google', state: 'on' })
  const sent = p.seen[0]!
  assert.deepEqual([sent.form.get('code'), sent.form.get('client_id'), sent.form.get('client_secret'), sent.form.get('redirect_uri'), sent.form.get('grant_type')], ['code-1', 'gid', 'gsecret', REDIRECT, 'authorization_code'])
  assert.equal(link.searchParams.get('code_challenge'), (await import('../../core/oauth.ts')).pkceChallenge(sent.form.get('code_verifier')!))
  assert.deepEqual(JSON.parse(readFileSync(s.secretsFile, 'utf8')).google, { access: 'g-access-1', refresh: 'g-refresh-1' })
  assert.equal(statSync(s.secretsFile).mode & 0o777, 0o600)
  assert.equal(s.row('google').state, 'on')
  assert.ok(!JSON.stringify(done).includes('g-access-1'))
})

test('a declined consent leaves the connector off and says why, and the token endpoint is never called', async t => {
  const p = await fakeProvider(t, () => GOOGLE)
  const s = setup(p.base)
  const link = started(s.flow.start('google', REDIRECT))
  const done = await s.flow.finish({ state: link.searchParams.get('state')!, error: 'access_denied' })
  assert.deepEqual(done, { refused: 'You declined the request, so nothing was connected.' })
  assert.equal(p.seen.length, 0)
  assert.equal(s.row('google').state, 'unset')
  assert.equal(JSON.parse(readFileSync(s.secretsFile, 'utf8')).google, undefined)
})

test('a wrong state is refused, and a state works once', async t => {
  const p = await fakeProvider(t, () => GOOGLE)
  const s = setup(p.base)
  const link = started(s.flow.start('google', REDIRECT))
  const state = link.searchParams.get('state')!
  assert.deepEqual(await s.flow.finish({ state: 'forged', code: 'c' }), UNKNOWN)
  assert.equal(p.seen.length, 0)
  assert.ok('connector' in await s.flow.finish({ state, code: 'c' }))
  assert.ok('refused' in await s.flow.finish({ state, code: 'c' }))
  assert.equal(p.seen.length, 1)
})

test('a sign-in left open past its time is refused', async t => {
  const p = await fakeProvider(t, () => GOOGLE)
  let now = 1_000_000
  const s = setup(p.base)
  const flow = connectFlow({ envFile: s.envFile, now: () => now, ttlMs: 600_000, endpoints: { google: { authorize: `${p.base}/a`, token: `${p.base}/t`, pkce: true }, slack: { authorize: '', token: '', pkce: false } } })
  const link = started(flow.start('google', REDIRECT))
  now += 600_001
  assert.deepEqual(await flow.finish({ state: link.searchParams.get('state')!, code: 'c' }), UNKNOWN)
})

test('a Google grant that skips Gmail or Calendar saves nothing', async t => {
  const p = await fakeProvider(t, () => ({ ...GOOGLE, scope: 'openid email' }))
  const s = setup(p.base)
  const link = started(s.flow.start('google', REDIRECT))
  const done = await s.flow.finish({ state: link.searchParams.get('state')!, code: 'c' })
  assert.ok('refused' in done && /Gmail and Calendar/.test(done.refused))
  assert.equal(s.row('google').state, 'unset')
})

test('with no client id for a provider, connect says so in plain words and opens nothing', async t => {
  const p = await fakeProvider(t, () => GOOGLE)
  const s = setup(p.base, {})
  const r = s.flow.start('google', REDIRECT)
  assert.deepEqual(r, { refused: 'Kage has no Google sign-in app on this Mac yet. Add your own app in oauth-apps.json, or wait for the Kage app.' })
})

test('only a loopback redirect from the app bridge is accepted', async t => {
  const p = await fakeProvider(t, () => GOOGLE)
  const s = setup(p.base)
  for (const bad of ['https://evil.example.test/oauth/callback', 'http://127.0.0.1:8798/other', 'http://localhost:8798/oauth/callback', undefined]) assert.ok('refused' in s.flow.start('google', bad) , String(bad))
})

test('connect github runs the GitHub app setup page instead of a sign-in', async t => {
  const p = await fakeProvider(t, () => ({}))
  const s = setup(p.base, {}, { start: async () => ({ url: 'http://127.0.0.1:5555/' }) })
  assert.deepEqual(await s.flow.start('github', REDIRECT), { url: 'http://127.0.0.1:5555/' })
  assert.deepEqual(p.seen, [])
  assert.deepEqual(await s.flow.start('github', undefined), { url: 'http://127.0.0.1:5555/' })
})

test('a finished Google sign-in tells the hub, so it can clear a revoked-access warning', async t => {
  const p = await fakeProvider(t, () => GOOGLE)
  const heard: string[] = []
  const s = setup(p.base, undefined, undefined, c => heard.push(c))
  await s.flow.finish({ state: started(s.flow.start('google', REDIRECT)).searchParams.get('state')!, code: 'c' })
  assert.deepEqual(heard, ['google'])
})

test('sign in with Slack saves the bot and user tokens, and the row names the app token it still needs', async t => {
  const p = await fakeProvider(t, () => ({ ok: true, access_token: 'xoxb-test-1', authed_user: { access_token: 'xoxp-test-1' } }))
  const s = setup(p.base)
  const link = started(s.flow.start('slack', REDIRECT))
  assert.equal(link.searchParams.get('code_challenge'), null)
  await s.flow.finish({ state: link.searchParams.get('state')!, code: 'c' })
  assert.deepEqual(readSettings(s.envFile).secrets.slack, { bot: 'xoxb-test-1', user: 'xoxp-test-1' })
  assert.deepEqual(s.row('slack'), { name: 'slack', state: 'unset', missing: ['slack.app'], step: s.row('slack').step, keys: [{ key: 'slack.app', label: 'App-level token' }, { key: 'slack.signing', label: 'Signing secret' }] })
})

test('disconnect removes the tokens and the connector reads off again', async t => {
  const p = await fakeProvider(t, () => GOOGLE)
  const s = setup(p.base)
  await s.flow.finish({ state: started(s.flow.start('google', REDIRECT)).searchParams.get('state')!, code: 'c' })
  assert.deepEqual(s.flow.off('google'), { text: 'google is off. The grant stays in your Google account until you remove it at myaccount.google.com/permissions.' })
  assert.equal(s.row('google').state, 'unset')
  assert.equal(JSON.parse(readFileSync(s.secretsFile, 'utf8')).google, undefined)
})

test('whatsapp and voice have no sign-in, so connect says why', async t => {
  const p = await fakeProvider(t, () => GOOGLE)
  const s = setup(p.base)
  assert.match((s.flow.start('whatsapp', REDIRECT) as { unsupported: string }).unsupported, /QR code/)
  assert.deepEqual(s.flow.start('nonsense', REDIRECT), { refused: 'Kage cannot connect nonsense.' })
})

test('disconnect of a name that is not a connector is refused, not a crash', async t => {
  const p = await fakeProvider(t, () => GOOGLE)
  const s = setup(p.base)
  assert.deepEqual(s.flow.off('nonsense'), { refused: 'Kage cannot disconnect nonsense.' })
})

test('a sign-in whose settings cannot be read is refused in plain words', async t => {
  const p = await fakeProvider(t, () => GOOGLE)
  const s = setup(p.base)
  const link = started(s.flow.start('google', REDIRECT))
  writeFileSync(join(s.dir, 'config.json'), '{not json')
  const done = await s.flow.finish({ state: link.searchParams.get('state')!, code: 'c' })
  assert.ok('refused' in done)
})

test('a provider that is already on refuses a new sign-in, so live tokens are never overwritten', async t => {
  const p = await fakeProvider(t, () => GOOGLE)
  const s = setup(p.base)
  await s.flow.finish({ state: started(s.flow.start('google', REDIRECT)).searchParams.get('state')!, code: 'c' })
  assert.deepEqual(s.flow.start('google', REDIRECT), { refused: 'Google is already connected. Disconnect it first.' })
  writeFileSync(s.secretsFile, JSON.stringify({ slack: { bot: 'b', user: 'u', app: 'a' } }), { mode: 0o600 })
  assert.deepEqual(s.flow.start('slack', REDIRECT), { refused: 'Slack is already connected. Disconnect it first.' })
})

test('a Google grant that has trouble can be signed in again, though it still reads as on', async t => {
  const p = await fakeProvider(t, () => GOOGLE)
  let trouble = false
  const s = setup(p.base, undefined, undefined, undefined, () => trouble)
  await s.flow.finish({ state: started(s.flow.start('google', REDIRECT)).searchParams.get('state')!, code: 'c' })
  assert.deepEqual(s.flow.start('google', REDIRECT), { refused: 'Google is already connected. Disconnect it first.' })
  trouble = true
  started(s.flow.start('google', REDIRECT))
})

test('connect github with an app that is installed nowhere opens its install page, not a second setup', async t => {
  const p = await fakeProvider(t, () => ({}))
  const s = setup(p.base)
  let started = 0
  const flow = connectFlow({ envFile: s.envFile, githubInstall: () => 'https://github.com/apps/kage-me/installations/new', github: { start: async () => { started++; return { url: 'x' } } } })
  assert.deepEqual(await flow.start('github', REDIRECT), { url: 'https://github.com/apps/kage-me/installations/new' })
  assert.equal(started, 0)
})

test('a sign-in that was open while Kage restarted is not blamed on the person, and says to try again', async t => {
  const p = await fakeProvider(t, () => GOOGLE)
  const s = setup(p.base)
  const link = started(s.flow.start('google', REDIRECT))
  const restarted = setup(p.base).flow
  assert.deepEqual(await restarted.finish({ state: link.searchParams.get('state')!, code: 'c' }), UNKNOWN)
  assert.equal(p.seen.length, 0)
})
