import { test } from 'node:test'
import assert from 'node:assert/strict'
import { call, KEY, setup } from './app-bridge-setup.ts'

const post = (port: number, action: string, body: unknown, headers: Record<string, string>) =>
  fetch(`http://127.0.0.1:${port}/api/act/${action}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })

test('connect from the app asks the hub as the owner, with the bridge own redirect, and returns the sign-in link', async t => {
  const { port, hub, signIn } = await setup(t, q => (q.type === 'connect' ? { type: 'connect', url: 'https://accounts.example.test/auth?state=s1' } : { type: q.type }))
  const cookie = await signIn()
  const r = await post(port, 'connect', { connector: 'google', redirect: 'http://evil.example.test/x', ownerKey: 'forged' }, { cookie, origin: `http://127.0.0.1:${port}` })
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), { type: 'connect', url: 'https://accounts.example.test/auth?state=s1' })
  assert.deepEqual(hub.asked.at(-1), { type: 'connect', connector: 'google', redirect: `http://127.0.0.1:${port}/oauth/callback`, via: 'app', ownerKey: KEY })
})

test('disconnect from the app reaches the hub, and a refusal comes back as 403 with its reason', async t => {
  const { port, hub, signIn } = await setup(t, q => ({ type: q.type, refused: 'Slack is how Kage hears you, so it cannot be turned off here.' }))
  const headers = { cookie: await signIn(), origin: `http://127.0.0.1:${port}` }
  const r = await post(port, 'disconnect', { connector: 'slack' }, headers)
  assert.equal(r.status, 403)
  assert.deepEqual(hub.asked.at(-1), { type: 'disconnect', connector: 'slack', via: 'app', ownerKey: KEY })
})

test('connect with a bad name, no session or another origin never reaches the hub', async t => {
  const { port, hub, signIn } = await setup(t)
  const cookie = await signIn()
  const origin = `http://127.0.0.1:${port}`
  assert.equal((await post(port, 'connect', { connector: 'google; rm' }, { cookie, origin })).status, 400)
  assert.equal((await post(port, 'connect', {}, { cookie, origin })).status, 400)
  assert.equal((await post(port, 'connect', { connector: 'google' }, { origin })).status, 401)
  assert.equal((await post(port, 'connect', { connector: 'google' }, { cookie, origin: 'https://evil.example.test' })).status, 403)
  assert.deepEqual(hub.asked, [])
})

test('the redirect from the provider hands the hub its code and state, needs no session, and shows a plain page', async t => {
  const { port, hub } = await setup(t, q => ({ type: q.type, connector: 'google', state: 'on' }))
  const r = await call(port, 'GET', '/oauth/callback?state=s1&code=c1')
  assert.equal(r.status, 200)
  assert.deepEqual(hub.asked, [{ type: 'oauth', state: 's1', code: 'c1', ownerKey: KEY }])
  assert.match(r.body, /Google is connected/)
  assert.match(String(r.headers['content-security-policy']), /default-src 'none'/)
  assert.ok(!r.body.includes('c1'))
})

test('a refused sign-in shows the reason as text, escaped, and a bad redirect never reaches the hub', async t => {
  const { port, hub } = await setup(t, q => ({ type: q.type, refused: 'You declined <b>the</b> request.' }))
  const r = await call(port, 'GET', '/oauth/callback?state=s1&error=access_denied')
  assert.equal(r.status, 400)
  assert.ok(r.body.includes('You declined &lt;b&gt;the&lt;/b&gt; request.'))
  assert.deepEqual(hub.asked.at(-1), { type: 'oauth', state: 's1', error: 'access_denied', ownerKey: KEY })
  hub.asked.length = 0
  assert.equal((await call(port, 'GET', `/oauth/callback?code=${'x'.repeat(5000)}&state=s1`)).status, 400)
  assert.equal((await call(port, 'POST', '/oauth/callback')).status, 405)
  assert.deepEqual(hub.asked, [])
})

test('whatsapp-link from the app reaches the hub as the owner and returns its answer, and needs a session and the same origin', async t => {
  const { port, hub, signIn } = await setup(t, q => ({ type: q.type, status: 'SCAN_QR_CODE', qr: 'data:image/png;base64,AAAA' }))
  const cookie = await signIn()
  const origin = `http://127.0.0.1:${port}`
  const r = await post(port, 'whatsapp-link', {}, { cookie, origin })
  assert.deepEqual([r.status, await r.json()], [200, { type: 'whatsapp-link', status: 'SCAN_QR_CODE', qr: 'data:image/png;base64,AAAA' }])
  assert.deepEqual(hub.asked.at(-1), { type: 'whatsapp-link', via: 'app', ownerKey: KEY })
  const asked = hub.asked.length
  assert.equal((await post(port, 'whatsapp-link', {}, { origin })).status, 401)
  assert.equal((await post(port, 'whatsapp-link', {}, { cookie, origin: 'https://evil.example.test' })).status, 403)
  assert.equal(hub.asked.length, asked)
})

test('a setting with a bad value comes back with its reason, and never reaches the hub', async t => {
  const { port, hub, signIn } = await setup(t)
  const r = await post(port, 'settings-save', { talkPerHour: 0 }, { cookie: await signIn(), origin: `http://127.0.0.1:${port}` })
  assert.equal(r.status, 400)
  assert.deepEqual(await r.json(), { refused: 'Hourly limit is a whole number from 1 to 5000' })
  assert.deepEqual(hub.asked, [])
})

test('Slack may take longer than a normal answer, both to make the app and to swap the code', async t => {
  const slow = (answer: object) => new Promise<object>(done => setTimeout(() => done(answer), 5_600))
  const { port, signIn } = await setup(t, q => slow(q.type === 'connect' ? { type: 'connect', url: 'https://slack.example.test/x' } : { type: 'oauth', connector: 'slack', state: 'on' }))
  const cookie = await signIn()
  const [made, back] = await Promise.all([post(port, 'connect', { connector: 'slack', token: 'xoxe.xoxp-1-fake' }, { cookie, origin: `http://127.0.0.1:${port}` }), call(port, 'GET', '/oauth/callback?state=s1&code=c1')])
  assert.deepEqual([made.status, back.status], [200, 200])
  assert.match(back.body, /Slack is connected/)
})

test('a Slack sign-in that still lacks a key never says it is connected', async t => {
  const { port } = await setup(t, () => ({ type: 'oauth', connector: 'slack', state: 'unset' }))
  const r = await call(port, 'GET', '/oauth/callback?state=s1&code=c1')
  assert.match(r.body, /still missing/)
  assert.doesNotMatch(r.body, /is connected/)
})
