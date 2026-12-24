import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { ServerResponse } from 'node:http'
import { join } from 'node:path'
import { call } from './app-bridge-setup.ts'
import { HOST, ORIGIN, world } from './phone-door-setup.ts'

const logged = (t: TestContext) => {
  const lines: string[] = []
  t.mock.method(console, 'error', (...parts: unknown[]) => { lines.push(parts.join(' ')) })
  return lines
}
const REFUSED = { status: 403, body: '{"error":"not allowed"}' }
const seen = (reply: { status: number; body: string }) => ({ status: reply.status, body: reply.body })
const tell = { key: 'app:1', text: 'hi' }

async function paired(t: TestContext) {
  const log = logged(t), w = await world(t)
  await w.on()
  const phone = await w.pair()
  w.hub.asked.length = 0
  return { w, log, ...phone }
}

test('an unpaired phone reads nothing and tells Kage nothing', async t => {
  const log = logged(t), w = await world(t)
  await w.on()
  for (const [method, path] of [['GET', '/api/threads'], ['GET', '/api/events'], ['GET', '/'], ['POST', '/api/act/tell'], ['GET', '/api/file?ref=C0TEST1_1.1/note.md']] as const)
    assert.deepEqual(seen(await w.phone(method, path, { ...method === 'POST' && { body: tell } })), REFUSED, path)
  assert.deepEqual(w.hub.asked, [])
  assert.match(log.join('\n'), /phone door: refused not-paired GET "\/api\/threads"/)
})

test('another Tailscale login is refused, paired cookie and all', async t => {
  const { w, cookie, log } = await paired(t)
  assert.deepEqual(seen(await w.phone('GET', '/api/threads', { cookie, headers: { 'tailscale-user-login': 'guest@example.com' } })), REFUSED)
  assert.deepEqual(seen(await w.phone('POST', '/api/pair/ask', { headers: { 'tailscale-user-login': 'guest@example.com' } })), REFUSED)
  assert.match(log.join('\n'), /refused other-login/)
})

test('a request with no Tailscale header is refused', async t => {
  const { w, cookie } = await paired(t)
  assert.deepEqual(seen(await w.phone('GET', '/api/threads', { cookie, without: ['tailscale-user-login'] })), REFUSED)
  assert.deepEqual(seen(await w.phone('GET', '/api/threads', { cookie, headers: { 'tailscale-funnel-request': '?1' } })), REFUSED)
  assert.deepEqual(w.hub.asked, [])
})

test('a wrong Host is refused', async t => {
  const { w, cookie } = await paired(t)
  for (const host of ['box.tail1.ts.net', `127.0.0.1:${w.door()}`, `evil.example:8444`])
    assert.deepEqual(seen(await w.phone('GET', '/api/threads', { cookie, headers: { host } })), REFUSED, host)
  assert.deepEqual(w.hub.asked, [])
})

test('a wrong or missing Origin on a write is refused', async t => {
  const { w, cookie } = await paired(t)
  for (const headers of [{ origin: 'https://evil.example' }, { origin: `http://${HOST}` }, { origin: 'https://box.tail1.ts.net:8443' }])
    assert.deepEqual(seen(await w.phone('POST', '/api/act/tell', { cookie, headers, body: tell })), REFUSED, headers.origin)
  assert.deepEqual(seen(await w.phone('POST', '/api/act/tell', { cookie, body: tell, without: ['origin'] })), REFUSED)
  assert.deepEqual(w.hub.asked, [])
})

test('a removed phone is refused at once, and its open stream ends', { timeout: 10_000 }, async t => {
  const { w, cookie, id } = await paired(t)
  const events = await w.stream(cookie)
  assert.equal(events.statusCode, 200)
  const ended = new Promise<string>(done => events.once('close', () => done('closed')))
  await w.owner('remove', { id })
  assert.equal(await Promise.race([ended, new Promise(done => setTimeout(done, 2000, 'still open'))]), 'closed')
  w.hub.asked.length = 0
  assert.deepEqual(seen(await w.phone('POST', '/api/act/tell', { cookie, body: tell })), REFUSED)
  assert.deepEqual(w.hub.asked.filter(q => q.type === 'tell'), [])
  for (const path of ['/', '/api/ping']) assert.deepEqual(seen(await w.phone('GET', path, { cookie })), REFUSED, path)
})

test('five wrong numbers close the window, and nobody gets in', async t => {
  logged(t)
  const w = await world(t)
  await w.on()
  await w.owner('open')
  const asked = await w.ask()
  const wrong = asked.number === '000000' ? '000001' : '000000'
  const answers: unknown[] = []
  for (let n = 0; n < 5; n++) answers.push((await w.owner('allow', { number: wrong })).body.answer)
  assert.deepEqual(answers.at(-1), { kind: 'too-many-tries' })
  assert.deepEqual((await w.owner('allow', { number: asked.number })).body.answer, { kind: 'too-many-tries' })
  const claimed = await w.claim(asked.secret)
  assert.equal(claimed.headers['set-cookie'], undefined)
  assert.equal(JSON.parse(claimed.body).state, 'too-many-tries')
  assert.deepEqual((await w.owner('look')).body.phones, [])
})

test('a number older than five minutes lets nobody in', async t => {
  logged(t)
  const w = await world(t)
  await w.on()
  await w.owner('open')
  const asked = await w.ask()
  w.clock.now += 5 * 60_000
  assert.deepEqual((await w.owner('allow', { number: asked.number })).body.answer, { kind: 'expired' })
  const claimed = await w.claim(asked.secret)
  assert.equal(claimed.headers['set-cookie'], undefined)
  assert.equal(JSON.parse(claimed.body).state, 'expired')
})

test('a paired phone cannot do what only the computer may', async t => {
  const { w, cookie, id, log } = await paired(t)
  const tries: [string, string, unknown][] = [
    ['POST', '/api/act/connect', { connector: 'slack' }], ['POST', '/api/act/option-set', { key: 'harness.sandbox', value: false }],
    ['POST', '/api/act/verdict', { id: 'c1', behavior: 'allow', always: true }], ['POST', '/api/run/restart', {}], ['POST', '/mint', {}], ['POST', '/stop', {}],
    ['POST', '/api/talk/check?host=box', {}], ['GET', '/api/phone', undefined], ['POST', '/api/phone/open', {}], ['POST', '/api/phone/remove', { id }],
  ]
  for (const [method, path, body] of tries) assert.deepEqual(seen(await w.phone(method, path, { cookie, body })), REFUSED, path)
  assert.deepEqual(seen(await w.phone('GET', '/open?t=x', { cookie })), REFUSED)
  assert.deepEqual(w.hub.asked.filter(q => q.watching !== true), [])
  assert.equal((await w.owner('look')).body.phones.length, 1)
  assert.doesNotMatch(log.join('\n'), new RegExp(cookie.split('=')[1]!))
})

test('extra fields on an allowed action never reach the hub', async t => {
  const { w, cookie } = await paired(t)
  const reply = await w.phone('POST', '/api/act/tell', { cookie, body: { ...tell, ownerKey: 'x', via: 'terminal', type: 'option-set', redirect: 'http://evil.example' } })
  assert.equal(reply.status, 200)
  const [{ ownerKey, ...sent } = { ownerKey: '' }] = w.hub.asked
  assert.deepEqual(sent, { type: 'tell', key: 'app:1', text: 'hi', via: 'app' })
  assert.notEqual(ownerKey, 'x')
})

test('a paired phone chats, reads, uploads and opens a saved file', async t => {
  const { w, cookie, set } = await paired(t)
  assert.match(set, /^__Host-kage_phone=[0-9a-f]{64}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=5184000$/)
  assert.equal((await w.phone('GET', '/api/cards', { cookie })).status, 200)
  assert.match((await w.phone('GET', '/', { cookie })).body, /<title>Kage/)
  assert.equal((await w.phone('GET', '/api/file?ref=C0TEST1_1.1/note.md', { cookie })).body, 'saved words')
  assert.equal((await w.phone('POST', '/api/act/tell', { cookie, body: tell })).status, 200)
  const uploaded = await w.phone('POST', '/api/upload?key=app:1', { cookie, body: 'file bytes', headers: { 'x-file-name': 'a.txt', 'content-type': 'text/plain' } })
  assert.equal(readFileSync(join(w.dir, 'files', JSON.parse(uploaded.body).ref), 'utf8'), 'file bytes')
  const big = await w.phone('POST', '/api/act/tell', { cookie, body: { key: 'app:1', text: 'x'.repeat(70_000) } })
  assert.equal(big.status, 413)
  const events = await w.stream(cookie)
  assert.equal(events.headers['content-type'], 'text/event-stream')
  events.destroy()
})

test('the saved list is for the owner only and holds no token', async t => {
  const { w, cookie } = await paired(t)
  const file = join(w.dir, 'phones.json')
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.doesNotMatch(readFileSync(file, 'utf8'), new RegExp(cookie.split('=')[1]!))
})

test('a crash between saving the list and sending the cookie leaves a phone nobody can use', async t => {
  logged(t)
  const w = await world(t)
  await w.on()
  await w.owner('open')
  const asked = await w.ask()
  await w.owner('allow', { number: asked.number })
  const real = ServerResponse.prototype.setHeader
  const crash = t.mock.method(ServerResponse.prototype, 'setHeader', function (this: ServerResponse, name: string, value: string) {
    if (name === 'set-cookie') throw new Error('crashed here')
    return real.call(this, name, value)
  })
  const claimed = await w.claim(asked.secret)
  crash.mock.restore()
  assert.equal(claimed.status, 500)
  assert.equal(claimed.headers['set-cookie'], undefined)
  await w.restart()
  assert.equal(JSON.parse((await w.claim(asked.secret)).body).state, 'unknown')
  assert.deepEqual(seen(await w.phone('GET', '/api/threads')), REFUSED)
  const [orphan] = (await w.owner('look')).body.phones as { id: string }[]
  assert.ok(orphan)
  await w.owner('remove', { id: orphan.id })
  assert.deepEqual((await w.owner('look')).body.phones, [])
})

test('the computer side needs the signed-in app and its own origin', async t => {
  const w = await world(t), { port, session } = w.computer()
  const origin = `http://127.0.0.1:${port}`
  assert.equal((await call(port, 'GET', '/api/phone')).status, 401)
  assert.equal((await call(port, 'POST', '/api/phone/on', { origin })).status, 401)
  assert.equal((await call(port, 'POST', '/api/phone/on', { cookie: session })).status, 403)
  assert.equal((await call(port, 'POST', '/api/phone/on', { cookie: session, origin: ORIGIN })).status, 403)
  assert.equal((await call(port, 'GET', '/api/phone', { cookie: session, 'sec-fetch-site': 'cross-site' })).status, 403)
  assert.deepEqual(w.tailscale.ran(), [])
})
