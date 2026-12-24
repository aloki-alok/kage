import { test } from 'node:test'
import assert from 'node:assert/strict'
import { knock, phoneComputer, PHONE_HTTPS_PORT, sameAccount } from '../phone-knock.ts'

const status = (self: object = {}, login = 'owner@example.com') => ({
  BackendState: 'Running', TUN: true,
  Self: { DNSName: 'box.tail0000.ts.net.', UserID: 7, TailscaleIPs: ['100.64.0.1', 'fd7a:115c:a1e0::1'], ...self },
  User: { 7: { LoginName: login } },
})
const computer = phoneComputer(status())
const HOST = 'box.tail0000.ts.net:8444'
const headers = (more: Record<string, string | string[] | undefined> = {}) => ({ host: HOST, 'x-forwarded-for': '100.64.0.2', 'tailscale-user-login': 'owner@example.com', origin: `https://${HOST}`, ...more })
const why = (got: ReturnType<typeof knock>) => got.ok ? 'in' : got.reason
const get = (more?: Record<string, string | string[] | undefined>, on = computer) => why(knock({ method: 'GET', headers: headers({ origin: undefined, ...more }) }, on))
const post = (more?: Record<string, string | string[] | undefined>, on = computer) => why(knock({ method: 'POST', headers: headers(more) }, on))

test('the owner\'s own phone on this computer\'s address gets in', () => {
  assert.equal(PHONE_HTTPS_PORT, 8444)
  assert.deepEqual(knock({ method: 'POST', headers: headers() }, computer), { ok: true, login: 'owner@example.com' })
  assert.equal(get(), 'in')
  assert.equal(why(knock({ method: 'HEAD', headers: headers({ origin: undefined }) }, computer)), 'in')
})

test('another Tailscale person, a tagged phone and a request with no login are refused', () => {
  assert.equal(post({ 'tailscale-user-login': 'friend@example.com' }), 'other-login')
  assert.equal(post({ 'tailscale-user-login': 'OWNER@example.com' }), 'other-login')
  assert.equal(post({ 'tailscale-user-login': 'owner@example.com, friend@example.com' }), 'other-login')
  assert.equal(post({ 'tailscale-user-login': ['owner@example.com'] }), 'no-login')
  assert.equal(post({ 'tailscale-user-login': '' }), 'no-login')
  assert.equal(post({ 'tailscale-user-login': undefined }), 'no-login')
})

test('a request from the public Funnel is refused, whatever else it claims', () => {
  for (const mark of ['?1', '?0', '']) {
    assert.equal(post({ 'tailscale-funnel-request': mark }), 'public-request', mark)
    assert.equal(get({ 'tailscale-funnel-request': mark }), 'public-request', mark)
  }
})

test('the Host must be this computer with the phone port, letter for letter', () => {
  for (const host of [undefined, 'box.tail0000.ts.net', 'box.tail0000.ts.net:443', 'box.tail0000.ts.net:8443', 'box.tail0000.ts.net.:8444', 'BOX.tail0000.ts.net:8444', '127.0.0.1:8799', 'localhost:8444', 'box.tail0000.ts.net:8444.evil.example', 'evil.example:8444'])
    assert.equal(get({ host }), 'wrong-host', String(host))
})

test('a write needs this exact origin, and a read with a foreign one is refused too', () => {
  for (const origin of [undefined, '', 'null', `http://${HOST}`, 'https://box.tail0000.ts.net', 'https://other.tail0000.ts.net:8444', `https://${HOST}/`, `https://${HOST}.evil.example`])
    assert.equal(post({ origin }), 'wrong-origin', String(origin))
  for (const method of ['PUT', 'DELETE', 'OPTIONS', 'PATCH', undefined]) assert.equal(why(knock({ method, headers: headers({ origin: undefined }) }, computer)), 'wrong-origin', String(method))
  assert.equal(get({ origin: 'https://evil.example' }), 'wrong-origin')
})

test('a tagged computer refuses everyone and says why', () => {
  const tagged = phoneComputer(status({ Tags: ['tag:server'] }, 'tagged-devices'))
  const got = knock({ method: 'GET', headers: headers({ 'tailscale-user-login': 'tagged-devices' }) }, tagged)
  assert.ok(!got.ok && got.reason === 'computer-tagged' && got.why.includes('tagged'))
})

test('a computer that cannot say who it is refuses everyone', () => {
  const refuses = (on: unknown, reason: string) => {
    for (const login of ['owner@example.com', '', undefined]) assert.equal(post({ 'tailscale-user-login': login }, phoneComputer(on)), reason, JSON.stringify(on))
  }
  for (const broken of [undefined, null, 'Running', {}, { ...status(), BackendState: 'Stopped' }, status({ DNSName: '' }), status({ DNSName: 5 })]) refuses(broken, 'no-tailscale')
  for (const nameless of [status({ UserID: 8 }), status({}, ''), { ...status(), User: undefined }]) refuses(nameless, 'computer-no-login')
  refuses(status({}, 'ownér@example.com'), 'login-not-plain')
})

test('every refusal has a plain sentence to show and a status', () => {
  const got = knock({ method: 'POST', headers: headers({ host: 'x' }) }, computer)
  assert.ok(!got.ok && got.status === 421 && got.why.endsWith('.'))
  const other = knock({ method: 'POST', headers: headers({ 'tailscale-user-login': 'x@example.com' }) }, computer)
  assert.ok(!other.ok && other.status === 403)
})

test('a user id too big for a JavaScript number still finds its owner', () => {
  const reported: unknown = JSON.parse('{"BackendState":"Running","TUN":true,"Self":{"DNSName":"box.tail0000.ts.net.","UserID":9007199254740993,"TailscaleIPs":["100.64.0.1"]},"User":{"9007199254740993":{"LoginName":"owner@example.com"}}}')
  assert.deepEqual(phoneComputer(reported), { id: Number('9007199254740993'), name: 'box.tail0000.ts.net', login: 'owner@example.com', addresses: ['100.64.0.1'], userspace: false })
})

test('a request that began on this computer, or does not say where it began, is refused', () => {
  for (const from of ['100.64.0.1', 'fd7a:115c:a1e0::1', '', undefined, ['100.64.0.2']]) assert.equal(get({ 'x-forwarded-for': from }), 'this-computer', String(from))
  assert.equal(phoneComputer(status({ TailscaleIPs: [] })).hasOwnProperty('reason'), true)
})

test('a computer whose Tailscale has no network device refuses everyone', () => {
  for (const TUN of [false, undefined]) assert.equal(get({}, phoneComputer({ ...status(), TUN })), 'userspace')
})

test('an account is its Tailscale user id with its login: a tailnet rename keeps it, another login or tailnet does not', () => {
  const made = { id: 7, login: 'owner@example.com', name: 'box.tail1.ts.net' }
  assert.equal(sameAccount(made, { ...made, name: 'box.fancy-name.ts.net' }), true)
  assert.equal(sameAccount(made, { id: 8, login: 'friend@example.com', name: made.name }), false)
  assert.equal(sameAccount(made, { ...made, id: 9 }), false)
  assert.equal(sameAccount(made, { ...made, login: 'friend@example.com' }), false)
  assert.equal(sameAccount({ id: 0, login: '', name: '' }, made), true)
})
