import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createVerify, generateKeyPairSync } from 'node:crypto'
import { appDeliveries, appInstallations, appJwt, failureTeller, GithubRefused, installationCall } from '../github-app.ts'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs1', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } })
const part = (jwt: string, i: number) => JSON.parse(Buffer.from(jwt.split('.')[i]!, 'base64url').toString())

test('the app token is an RS256 JWT signed with the app key, issued by the app, back-dated a minute and good for under ten minutes', () => {
  const now = Date.UTC(2026, 10, 22, 12)
  const jwt = appJwt(123456, privateKey, now)
  const [head, body, sig] = jwt.split('.')
  assert.equal(createVerify('RSA-SHA256').update(`${head}.${body}`).verify(publicKey, Buffer.from(sig!, 'base64url')), true)
  assert.deepEqual(part(jwt, 0), { alg: 'RS256', typ: 'JWT' })
  assert.deepEqual(part(jwt, 1), { iat: now / 1000 - 60, exp: now / 1000 + 540, iss: '123456' })
})

test('the installations are read with the app token, page by page', async () => {
  const asked: { url: string; auth: string }[] = []
  const pages: Record<string, { body: object[]; next?: string }> = {
    'https://api.github.com/app/installations?per_page=100': { body: [{ id: 41, account: { login: 'ryu-dev' } }], next: 'https://api.github.com/app/installations?per_page=100&page=2' },
    'https://api.github.com/app/installations?per_page=100&page=2': { body: [{ id: 42, account: { login: 'acme' } }] },
  }
  const fetch = async (url: string, init: RequestInit) => {
    asked.push({ url, auth: (init.headers as Record<string, string>).Authorization! })
    const p = pages[url]!
    return new Response(JSON.stringify(p.body), { headers: p.next ? { link: `<${p.next}>; rel="next"` } : {} })
  }
  const list = await appInstallations({ id: 123456, key: privateKey }, fetch as typeof globalThis.fetch)
  assert.deepEqual(list.map(i => i.id), [41, 42])
  assert.equal(asked.length, 2)
  assert.match(asked[0]!.auth, /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/)
})

test('a refused app token is an error that names the status, never a silent empty list', async () => {
  const fetch = async () => new Response('{"message":"Bad credentials"}', { status: 401 })
  await assert.rejects(appInstallations({ id: 1, key: privateKey }, fetch as typeof globalThis.fetch), /401/)
})

test('an installation call signs in with an installation token, reuses it until near its end, and names a refused call', async () => {
  const asked: { url: string; method: string; auth: string }[] = []
  let clock = Date.UTC(2026, 10, 25, 12)
  const fetch = async (url: string, init: RequestInit) => {
    asked.push({ url, method: init.method ?? 'GET', auth: (init.headers as Record<string, string>).Authorization! })
    if (url.endsWith('/access_tokens')) return new Response(JSON.stringify({ token: `t${asked.length}`, expires_at: new Date(clock + 3_600_000).toISOString() }))
    if (url.endsWith('/missing')) return new Response('{}', { status: 404 })
    return new Response('{"ok":true}')
  }
  const call = installationCall({ id: 1, key: privateKey }, fetch as typeof globalThis.fetch, () => clock)(41)
  assert.deepEqual(await call('GET', '/repos/acme/app/pulls/7'), { ok: true })
  await call('POST', '/repos/acme/app/pulls/7/reviews', { event: 'APPROVE' })
  assert.deepEqual(asked.map(a => a.url.replace('https://api.github.com', '')), ['/app/installations/41/access_tokens', '/repos/acme/app/pulls/7', '/repos/acme/app/pulls/7/reviews'])
  assert.equal(asked[1]!.auth, 'Bearer t1')
  clock += 3_400_000
  await call('GET', '/repos/acme/app/pulls/7')
  assert.equal(asked.at(-1)!.auth, 'Bearer t4')
  await assert.rejects(call('GET', '/missing'), /404 to GET \/missing/)
})

test('a GitHub that never answers fails the call instead of holding up every event behind it', async t => {
  const limits: number[] = []
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    limits.push(ms)
    const stop = new AbortController()
    setTimeout(() => stop.abort(new Error('no answer in time')), 5)
    return stop.signal
  })
  const silent = ((_: string, init?: RequestInit) => new Promise((_, no) => init?.signal?.addEventListener('abort', () => no(init.signal!.reason)))) as typeof fetch
  const tokenOnly = ((url: string, init?: RequestInit) => url.endsWith('/access_tokens')
    ? Promise.resolve(Response.json({ token: 't', expires_at: '2099-01-01T00:00:00Z' })) : silent(url, init)) as typeof fetch
  const app = { id: 1, key: privateKey }
  const calls = {
    installations: () => appInstallations(app, silent),
    deliveries: () => appDeliveries(app, silent).since(0),
    payload: () => appDeliveries(app, silent).payload('1'),
    token: () => installationCall(app, silent)(41)('GET', '/x'),
    call: () => installationCall(app, tokenOnly)(41)('GET', '/x'),
    write: () => installationCall(app, tokenOnly)(41)('PUT', '/x'),
  }
  const waited = new Promise<string>(r => setTimeout(() => r('still waiting'), 200))
  for (const [name, call] of Object.entries(calls)) assert.equal(await Promise.race([call().then(() => 'answered', e => (e as Error).message), waited]), 'no answer in time', name)
  assert.ok(limits.at(-1)! > limits.at(-3)!, 'a write that GitHub may already have made gets longer than a read')
  assert.ok(limits.every(ms => ms <= 60_000))
})

test('a repo GitHub will not open is told once a day with what to fix, and any other failure every time', () => {
  const told: string[] = []
  let now = 0
  const tell = failureTeller(t => told.push(t), () => now)
  const refused = (repo: string, what: string) => new GithubRefused(403, `GitHub answered 403 to GET /repos/${repo}/${what}`)
  tell(refused('acme/app', 'commits/1')); tell(refused('acme/app', 'rules/branches/main')); tell(refused('acme/web', 'commits/2'))
  assert.equal(told.length, 2)
  assert.match(told[0]!, /GitHub refused Kage on acme\/app/)
  tell(new Error('fetch failed')); tell(new Error('fetch failed'))
  assert.equal(told.length, 4)
  tell(new GithubRefused(500, 'GitHub answered 500 to GET /repos/acme/app/x')); tell(new GithubRefused(403, 'GitHub answered 403 to GET /repos/acme/new/x', true))
  assert.equal(told.length, 6)
  assert.match(told[5]!, /A GitHub event failed/)
  now = 25 * 3_600_000
  tell(refused('acme/app', 'commits/3'))
  assert.equal(told.length, 7)
})

test('a 403 that is a rate limit is told apart from missing access', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const limitedBy = async (answer: () => Response) => {
    const call = installationCall({ id: 1, key: privateKey.export({ type: 'pkcs1', format: 'pem' }).toString() }, (async (url: string) => String(url).includes('access_tokens') ? Response.json({ token: 't', expires_at: '2099-01-01T00:00:00Z' }) : answer()) as typeof fetch)
    return call(7)('GET', '/repos/acme/app/commits/1').then(() => undefined, (e: GithubRefused) => e.limited)
  }
  assert.equal(await limitedBy(() => new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0' } })), true)
  assert.equal(await limitedBy(() => new Response('{}', { status: 403, headers: { 'retry-after': '60' } })), true)
  assert.equal(await limitedBy(() => new Response('{"message":"You have exceeded a secondary rate limit"}', { status: 403 })), true)
  assert.equal(await limitedBy(() => new Response('{"message":"Resource not accessible by integration"}', { status: 403, headers: { 'x-ratelimit-remaining': '4990' } })), false)
})
