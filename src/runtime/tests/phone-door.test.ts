import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createECDH, randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { ServerResponse } from 'node:http'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Parts } from '../talk/line.ts'
import { appBridge } from '../app-bridge.ts'
import { call, KEY } from './app-bridge-setup.ts'
import { asked, headersFor, HOST, ORIGIN, signIn, until, world } from './phone-door-setup.ts'

const logged = (t: TestContext) => {
  const lines: string[] = []
  t.mock.method(console, 'error', (...parts: unknown[]) => { lines.push(parts.join(' ')) })
  return lines
}
const REFUSED = { status: 403, body: '{"error":"not allowed"}' }
const seen = (reply: { status: number; body: string }) => ({ status: reply.status, body: reply.body })
const tell = { key: 'app:1', text: 'hi' }
const OTHER_ACCOUNT = '{"code":"other-account","error":"This phone uses a different Tailscale account."}'

async function paired(t: TestContext) {
  const log = logged(t), w = await world(t)
  await w.on()
  const phone = await w.pair()
  w.hub.asked.length = 0
  return { w, log, ...phone }
}

test('an unpaired phone reads nothing of yours and tells Kage nothing', async t => {
  const log = logged(t), w = await world(t)
  await w.on()
  for (const [method, path] of [['GET', '/api/threads'], ['GET', '/api/events'], ['POST', '/api/act/tell'], ['GET', '/api/file?ref=C0TEST1_1.1/note.md']] as const)
    assert.deepEqual(seen(await w.phone(method, path, { ...method === 'POST' && { body: tell } })), REFUSED, path)
  assert.deepEqual(w.hub.asked, [])
  assert.match(log.join('\n'), /phone door: refused not-paired GET "\/api\/threads"/)
})

test('another Tailscale login is refused, paired cookie and all', async t => {
  const { w, cookie, log } = await paired(t)
  assert.equal((await w.phone('GET', '/api/threads', { cookie, headers: { 'tailscale-user-login': 'guest@example.com' } })).body, OTHER_ACCOUNT)
  assert.equal((await w.phone('POST', '/api/pair/ask', { headers: { 'tailscale-user-login': 'guest@example.com' } })).body, OTHER_ACCOUNT)
  assert.match(log.join('\n'), /told other-account/)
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
  for (const path of ['/api/cards', '/api/ping']) assert.deepEqual(seen(await w.phone('GET', path, { cookie })), REFUSED, path)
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
  const reply = await w.phone('POST', '/api/act/tell', { cookie, body: { ...tell, ownerKey: 'x', via: 'terminal', type: 'option-set', redirect: 'http://evil.example', onComputer: true } })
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

const CLOSED_TO_UNPAIRED = [
  '/api/ping', '/api/events', '/api/chat?key=app:1', '/api/cards', '/api/notes', '/api/kagelet?name=k', '/api/people', '/api/settings', '/api/file?ref=C0TEST1_1.1/note.md',
  '/api/board', '/api/health', '/api/spend', '/api/threads', '/api/waiting', '/api/jobs', '/api/connectors', '/api/phone', '/api/nothing', '/open?t=x', '/oauth/callback?code=x',
  '/mint', '/stop', '/api/upload?key=app:1', '/api/act/tell', '/api/run/restart', '/api/talk/start?key=app:1&talk=talk-0001', '/api/phone/allow', '/api/phone/open',
]

test('an unpaired phone loads the app page and its files with GET, and nothing else opens', async t => {
  logged(t)
  const w = await world(t)
  await w.on()
  for (const [path, body] of [['/', '<!doctype html><title>Kage</title>'], ['/assets/app.js', 'page code']] as const) {
    const reply = await w.phone('GET', path)
    assert.deepEqual([reply.status, reply.body, reply.headers['set-cookie']], [200, body, undefined], path)
  }
  for (const path of CLOSED_TO_UNPAIRED) for (const method of ['GET', 'POST', 'HEAD', 'PUT', 'DELETE']) {
    if (path.startsWith('/api/pair')) continue
    assert.equal((await w.phone(method, path)).status, 403, `${method} ${path}`)
  }
  for (const method of ['POST', 'HEAD', 'PUT']) assert.equal((await w.phone(method, '/')).status, 403, method)
  for (const path of ['/%2e%2e/phones.json', '/assets/..%2f..%2fphones.json', '/..%2fowner.key', '//api/threads', '/files/C0TEST1_1.1/note.md'])
    assert.doesNotMatch((await w.phone('GET', path)).body, /saved words|tokenHash|b2b2/, path)
  assert.equal((await w.phone('GET', '/', { headers: { 'tailscale-user-login': 'guest@example.com' } })).body, OTHER_ACCOUNT)
  assert.deepEqual(w.hub.asked, [])
})

const answered = (reply: { body: string }) => (JSON.parse(reply.body) as { state: string }).state

test('Deny after Allow stops the phone, and closing the window does not', async t => {
  logged(t)
  const w = await world(t)
  await w.on()
  await w.owner('open')
  const asked = await w.ask()
  const [waiting] = (await w.owner('look')).body.pairing.waiting
  const coming = async () => (await w.owner('look')).body.pairing.coming
  assert.equal((await w.owner('allow', { number: asked.number })).body.pairing.coming, true)
  assert.equal(await coming(), true)
  await w.owner('deny', { id: waiting.id })
  assert.equal(await coming(), false)
  const claimed = await w.claim(asked.secret)
  assert.deepEqual([answered(claimed), claimed.headers['set-cookie']], ['refused', undefined])
  await w.owner('open')
  const second = await w.ask()
  await w.owner('allow', { number: second.number })
  await w.owner('close')
  assert.equal(answered(await w.claim(second.secret)), 'paired')
})

test('removing a phone ends the talk it started', async t => {
  logged(t)
  const ended: string[] = []
  const parts = {
    hear: async () => '', speak: async function* () {}, cap: { full: () => false, add: () => {} },
    desk: { recent: [], open: [], sessions: () => [], news: async () => undefined },
    brain: { say: async () => '', forget: () => { ended.push('ended') }, used: () => ({ answers: 0, read: 0, reused: 0, wrote: 0 }), close: () => {} },
  } as unknown as Parts
  const w = await world(t, { talk: { room: mkdtempSync(join(tmpdir(), 'kage-talk-')), settings: () => ({ talk: {}, name: 'kage' }), open: async () => parts } })
  await w.on()
  const phone = await w.pair()
  assert.equal((await w.phone('POST', '/api/talk/start?key=app:1&talk=talk-0001', { cookie: phone.cookie })).status, 200)
  assert.deepEqual(ended, [])
  await w.owner('remove', { id: phone.id })
  assert.deepEqual(ended, ['ended'])
})

test('turning phones off ends the talk a phone started', async t => {
  logged(t)
  const ended: string[] = []
  const parts = {
    hear: async () => '', speak: async function* () {}, cap: { full: () => false, add: () => {} },
    desk: { recent: [], open: [], sessions: () => [], news: async () => undefined },
    brain: { say: async () => '', forget: () => { ended.push('ended') }, used: () => ({ answers: 0, read: 0, reused: 0, wrote: 0 }), close: () => {} },
  } as unknown as Parts
  const w = await world(t, { talk: { room: mkdtempSync(join(tmpdir(), 'kage-talk-')), settings: () => ({ talk: {}, name: 'kage' }), open: async () => parts } })
  await w.on()
  const phone = await w.pair()
  assert.equal((await w.phone('POST', '/api/talk/start?key=app:1&talk=talk-0001', { cookie: phone.cookie })).status, 200)
  assert.deepEqual(ended, [])
  await w.owner('off')
  assert.deepEqual(ended, ['ended'])
})

test('a phone that hangs up while Kage asks Tailscale who it is leaves no live stream behind', async t => {
  logged(t)
  const w = await world(t)
  await w.on()
  const phone = await w.pair()
  w.tailscale.set('slow', '')
  w.clock.now += 61_000
  w.hub.asked.length = 0
  const gone = w.begin(phone.cookie)
  await sleep(100)
  gone.destroy()
  await sleep(700)
  const before = w.hub.asked.length
  await sleep(300)
  assert.equal(w.hub.asked.length, before)
})

test('a request that came from this computer through Tailscale is refused', async t => {
  const { w, cookie } = await paired(t)
  assert.deepEqual(seen(await w.phone('GET', '/api/cards', { cookie, headers: { 'x-forwarded-for': '100.64.0.1' } })), REFUSED)
  assert.deepEqual(seen(await w.phone('GET', '/api/cards', { cookie, without: ['x-forwarded-for'] })), REFUSED)
})

for (const [how, spoil] of [['deleted', (file: string) => rmSync(file)], ['damaged', (file: string) => writeFileSync(file, 'no')]] as const)
  test(`when the list is ${how}, every open stream ends`, { timeout: 10_000 }, async t => {
    const { w, cookie } = await paired(t)
    const events = await w.stream(cookie)
    const ended = new Promise<string>(done => events.once('close', () => done('closed')))
    spoil(join(w.dir, 'phones.json'))
    assert.equal(await Promise.race([ended, sleep(3000, 'still open')]), 'closed')
  })

for (const [what, path, body] of [['an action', '/api/act/tell', JSON.stringify(tell)], ['an upload', '/api/upload?key=app:1', 'file bytes']] as const)
  test(`a phone taken off the list while ${what} is still arriving gets nothing done`, async t => {
    const { w, cookie } = await paired(t)
    const sending = w.send(cookie, path)
    sending.req.write(body.slice(0, 4))
    await sleep(100)
    writeFileSync(join(w.dir, 'phones.json'), JSON.stringify({ version: 1, devices: [] }))
    sending.req.end(body.slice(4))
    assert.equal(await sending.status.catch(() => 403), 403)
    await sleep(100)
    assert.deepEqual(w.hub.asked, [])
    assert.equal(existsSync(join(w.dir, 'files', 'app_1')), false)
  })

const said = (reply: { status: number; body: string }) => [reply.status, (JSON.parse(reply.body) as { code?: string }).code]

test('with nothing about identity stubbed, the owner phone pairs and gets in', async t => {
  logged(t)
  const w = await world(t)
  const free = createServer()
  await new Promise<void>(done => free.listen(0, '127.0.0.1', done))
  const { port } = free.address() as AddressInfo
  await new Promise(done => free.close(done))
  const dir = mkdtempSync(join(tmpdir(), 'kage-phone-real-'))
  const bridge = appBridge({ port: 0, sock: w.hub.sock, ownerKey: KEY, dist: join(w.dir, 'dist'), files: join(dir, 'files'), code: 'real', phone: { port, bin: () => w.tailscale.bin } })
  t.after(() => bridge.close())
  const computer = await bridge.listening, session = await signIn(computer)
  const owner = async (verb: string, body: object = {}) => (await asked(computer, session, verb, body)).body
  const phone = (method: string, path: string, body?: object, cookie?: string) => call(port, method, path, headersFor(method, { cookie }), body && JSON.stringify(body))
  await owner('on')
  await owner('open')
  const got = JSON.parse((await phone('POST', '/api/pair/ask')).body) as { secret: string; number: string }
  await owner('allow', { number: got.number })
  const cookie = String((await phone('POST', '/api/pair/claim', { secret: got.secret })).headers['set-cookie']).split(';')[0]!
  assert.equal((await phone('GET', '/api/cards', undefined, cookie)).status, 200)
})

test('another account is told only that it is another account', async t => {
  const { w, cookie } = await paired(t)
  const other = { 'tailscale-user-login': 'other@example.com' }
  const check = async () => {
    for (const path of ['/', '/api/cards']) assert.equal((await w.phone('GET', path, { cookie, headers: other })).body, OTHER_ACCOUNT, path)
  }
  await check()
  writeFileSync(join(w.dir, 'phones.json'), 'x')
  await check()
})

test('a damaged list tells the owner phone what is wrong, and still loads the page', async t => {
  const { w, cookie } = await paired(t)
  writeFileSync(join(w.dir, 'phones.json'), 'x')
  assert.deepEqual(said(await w.phone('GET', '/api/cards', { cookie })), [503, 'list-damaged'])
  assert.deepEqual(said(await w.phone('POST', '/api/pair/ask')), [503, 'list-damaged'])
  assert.equal((await w.phone('GET', '/', { cookie })).status, 200)
})

test('while Tailscale starts the phone is told so, and works again within seconds', async t => {
  const { w, cookie } = await paired(t)
  const status = readFileSync(join(w.tailscale.dir, 'status'), 'utf8')
  w.tailscale.set('status', '{"BackendState":"Starting"}')
  w.clock.now += 61_000
  const reply = await w.phone('GET', '/api/cards', { cookie })
  assert.deepEqual(said(reply), [503, 'tailscale-not-ready'])
  assert.doesNotMatch(reply.body, /example\.com|tail1/)
  assert.equal((await w.phone('GET', '/api/cards', { cookie, headers: { 'tailscale-user-login': 'other@example.com' } })).body, OTHER_ACCOUNT)
  w.tailscale.set('status', status)
  w.clock.now += 5_000
  assert.equal((await w.phone('GET', '/api/cards', { cookie })).status, 200)
})

test('a list that cannot record when a phone was last here does not lock it out', async t => {
  const { w, cookie } = await paired(t)
  chmodSync(w.dir, 0o500)
  t.after(() => chmodSync(w.dir, 0o700))
  w.clock.now += 61_000
  for (let i = 0; i < 3; i++) assert.equal((await w.phone('GET', '/api/cards', { cookie })).status, 200)
  assert.match((await w.owner('look')).body.problem, /could not save/)
  chmodSync(w.dir, 0o700)
  w.clock.now += 61_000
  assert.equal((await w.phone('GET', '/api/cards', { cookie })).status, 200)
  assert.equal((await w.owner('look')).body.problem, undefined)
})

const PHONE_ADDRESS = { endpoint: 'https://fcm.googleapis.com/fcm/send/one', keys: { p256dh: createECDH('prime256v1').generateKeys('base64url'), auth: randomBytes(16).toString('base64url') } }

test('a paired phone asks for alerts once, hears of a card that waits, and hears nothing after it is removed', { timeout: 10_000 }, async t => {
  logged(t)
  const sent: string[] = [], cards: object[] = []
  const w = await world(t, { alertMs: 20, post: async endpoint => { sent.push(endpoint); return 201 }, hub: q => ({ type: q.type, rows: q.type === 'cards' ? cards : [], notifications: true }) })
  await w.on()
  const { cookie, id } = await w.pair()
  const { key } = JSON.parse((await w.phone('GET', '/api/alerts', { cookie })).body) as { key: string }
  assert.equal(Buffer.from(key, 'base64url').length, 65)
  assert.equal((await w.phone('POST', '/api/alerts', { cookie, body: { ...PHONE_ADDRESS, endpoint: 'https://evil.example/x' } })).status, 400)
  assert.equal((await w.phone('POST', '/api/alerts', { cookie, body: PHONE_ADDRESS })).status, 200)
  await until(() => w.hub.asked.filter(q => q.type === 'cards').length > 1)
  cards.push({ id: 'c1', key: 'mac:1' })
  const seenAt = w.hub.asked.length
  await until(() => w.hub.asked.length > seenAt + 6)
  assert.deepEqual(sent, [])
  w.clock.now += 21_000
  await until(() => sent.length)
  assert.deepEqual(sent, [PHONE_ADDRESS.endpoint])
  await w.owner('remove', { id })
  cards.push({ id: 'c2', key: 'mac:1' })
  w.clock.now += 60_000
  await sleep(150)
  assert.equal(sent.length, 1)
  assert.doesNotMatch(readFileSync(join(w.dir, 'phone-alerts.json'), 'utf8'), /fcm/)
})

test('with phones turned off, Kage looks for nothing to tell them', { timeout: 10_000 }, async t => {
  logged(t)
  const w = await world(t, { alertMs: 20, post: async () => 201, hub: q => ({ type: q.type, rows: [], notifications: true }) })
  await w.on()
  const { cookie } = await w.pair(), looks = () => w.hub.asked.filter(q => q.type === 'waiting').length
  await w.phone('POST', '/api/alerts', { cookie, body: PHONE_ADDRESS })
  await until(() => looks() > 1)
  await w.owner('off')
  await sleep(60)
  const before = looks()
  await sleep(150)
  assert.equal(looks(), before)
})

test('alerts are only for a paired phone', async t => {
  logged(t)
  const w = await world(t)
  await w.on()
  for (const method of ['GET', 'POST']) assert.deepEqual(seen(await w.phone(method, '/api/alerts', { ...method === 'POST' && { body: PHONE_ADDRESS } })), REFUSED)
  const { port, session } = w.computer()
  assert.equal((await call(port, 'GET', '/api/alerts', { cookie: session })).status, 404)
  assert.equal(existsSync(join(w.dir, 'phone-alerts.json')), false)
})
