import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request } from 'node:http'
import { appToken, readToken } from '../owner-key.ts'
import { appBridge } from '../app-bridge.ts'

const KEY = 'b2'.repeat(32)
type Reply = { status: number; headers: Record<string, string | string[] | undefined>; body: string }

function call(port: number, method: string, path: string, headers: Record<string, string> = {}): Promise<Reply> {
  return new Promise((done, fail) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers: { host: `127.0.0.1:${port}`, ...headers } }, res => {
      let body = ''
      res.on('data', c => { body += c })
      res.on('end', () => done({ status: res.statusCode!, headers: res.headers, body }))
    })
    req.on('error', fail)
    req.end()
  })
}

function fakeHub(dir: string, answer: (q: Record<string, unknown>) => object | string) {
  const sock = join(dir, 'hub.sock')
  const asked: Record<string, unknown>[] = []
  const server = createServer(c => c.on('data', b => {
    const q = JSON.parse(String(b).trim()) as Record<string, unknown>
    asked.push(q)
    const reply = answer(q)
    c.end((typeof reply === 'string' ? reply : JSON.stringify(reply)) + '\n')
  }))
  server.listen(sock)
  return { sock, asked, close: () => server.close() }
}

async function setup(t: { after: (f: () => void) => void }, answer: (q: Record<string, unknown>) => object | string = q => ({ type: q.type, lines: ['ok'] }), now = () => 1_000_000) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-app-'))
  const dist = join(dir, 'dist')
  mkdirSync(dist)
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Kage</title>')
  writeFileSync(join(dir, 'owner.key'), KEY)
  const hub = fakeHub(dir, answer)
  const stops: number[] = []
  const bridge = appBridge({ port: 0, sock: hub.sock, ownerKey: KEY, dist, now, onStop: () => stops.push(1), eventsEveryMs: 50 })
  const port = await bridge.listening
  t.after(() => { bridge.close(); hub.close() })
  const mint = async () => JSON.parse((await call(port, 'POST', '/mint', { authorization: `Bearer ${appToken(KEY)}` })).body) as { url: string }
  const signIn = async () => {
    const { url } = await mint()
    const opened = await call(port, 'GET', new URL(url).pathname + new URL(url).search)
    return String(opened.headers['set-cookie']).split(';')[0]!
  }
  return { port, hub, mint, signIn, stops }
}

test('a page with no session, or a wrong one, gets 401 and the hub is never asked', async t => {
  const { port, hub } = await setup(t)
  assert.equal((await call(port, 'GET', '/api/health')).status, 401)
  assert.equal((await call(port, 'GET', '/api/health', { cookie: 'kage_app=1.abc.def' })).status, 401)
  assert.deepEqual(hub.asked, [])
})

test('mint needs the app token, so only the owner terminal can open a session', async t => {
  const { port } = await setup(t)
  assert.equal((await call(port, 'POST', '/mint')).status, 401)
  assert.equal((await call(port, 'POST', '/mint', { authorization: `Bearer ${readToken(KEY)}` })).status, 401)
  assert.equal((await call(port, 'POST', '/mint', { authorization: `Bearer ${appToken(KEY)}` })).status, 200)
})

test('a one-time token opens one session, then a second use or a wrong token gets 401', async t => {
  const { port, mint } = await setup(t)
  const { url } = await mint()
  const path = new URL(url).pathname + new URL(url).search
  const first = await call(port, 'GET', path)
  assert.equal(first.status, 303)
  assert.equal(first.headers.location, '/')
  const cookie = String(first.headers['set-cookie'])
  assert.match(cookie, /^kage_app=[^;]+; /)
  assert.deepEqual(cookie.split('; ').slice(1).map(a => a.replace(/=\d+$/, '=N')).sort(), ['HttpOnly', 'Max-Age=N', 'Path=/', 'SameSite=Strict'])
  assert.equal((await call(port, 'GET', path)).status, 401)
  assert.equal((await call(port, 'GET', '/open?t=nope')).status, 401)
})

test('a one-time token expires after a minute', async t => {
  let clock = 1_000_000
  const { port, mint } = await setup(t, undefined, () => clock)
  const { url } = await mint()
  clock += 61_000
  assert.equal((await call(port, 'GET', new URL(url).pathname + new URL(url).search)).status, 401)
})

test('with a session, the page reads health through the hub with the read token only', async t => {
  const { port, hub, signIn } = await setup(t)
  const cookie = await signIn()
  const r = await call(port, 'GET', '/api/health', { cookie })
  assert.equal(r.status, 200)
  assert.deepEqual(JSON.parse(r.body), { type: 'health', lines: ['ok'] })
  assert.deepEqual(hub.asked, [{ type: 'health', readToken: readToken(KEY) }])
})

test('a Host that is not this computer is refused before anything else', async t => {
  const { port, hub, signIn } = await setup(t)
  const cookie = await signIn()
  for (const host of ['evil.example', `evil.example:${port}`, `127.0.0.1:${port + 1}`])
    assert.equal((await call(port, 'GET', '/api/health', { host, cookie })).status, 421, host)
  assert.equal((await call(port, 'POST', '/mint', { host: 'evil.example', authorization: `Bearer ${appToken(KEY)}` })).status, 421)
  assert.equal(hub.asked.length, 0)
})

test('the owner key and the tokens made from it never reach the page, even when the hub echoes them', async t => {
  const { port, signIn } = await setup(t, q => ({ ...q, ownerKey: KEY }))
  const cookie = await signIn()
  const replies = [await call(port, 'GET', '/api/health', { cookie }), await call(port, 'GET', '/api/board', { cookie }), await call(port, 'GET', '/', { cookie }), await call(port, 'GET', '/api/ping')]
  for (const r of replies) for (const secret of [KEY, readToken(KEY), appToken(KEY)]) assert.ok(!JSON.stringify(r).includes(secret), `${r.status} ${r.body}`)
  assert.equal(replies[0]!.status, 502)
})

test('each token made from the owner key is hidden alone, not only next to the key', async t => {
  for (const secret of [readToken(KEY), appToken(KEY)]) {
    const { port, signIn } = await setup(t, q => ({ type: q.type, echoed: secret }))
    const r = await call(port, 'GET', '/api/health', { cookie: await signIn() })
    assert.equal(r.status, 502, r.body)
    assert.ok(!r.body.includes(secret))
  }
})

test('a session cookie with a forged signature gets 401 and the hub is never asked', async t => {
  const { port, hub } = await setup(t)
  const forged = `kage_app=1000000.${'ab'.repeat(16)}.${'cd'.repeat(32)}`
  assert.equal((await call(port, 'GET', '/api/health', { cookie: forged })).status, 401)
  assert.deepEqual(hub.asked, [])
})

test('a session signed with a time in the future gets 401', async t => {
  let clock = 2_000_000
  const { port, signIn } = await setup(t, undefined, () => clock)
  const cookie = await signIn()
  clock = 1_000_000
  assert.equal((await call(port, 'GET', '/api/health', { cookie })).status, 401)
})

test('a session outlives a bridge restart for 30 days, then ends', async t => {
  let clock = 1_000_000
  const first = await setup(t, undefined, () => clock)
  const cookie = await first.signIn()
  const second = await setup(t, undefined, () => clock)
  assert.equal((await call(second.port, 'GET', '/api/health', { cookie })).status, 200)
  clock += 31 * 24 * 3_600_000
  assert.equal((await call(second.port, 'GET', '/api/health', { cookie })).status, 401)
})

test('the page is served from the built folder with headers that keep it in its own tab', async t => {
  const { port } = await setup(t)
  const r = await call(port, 'GET', '/chats')
  assert.equal(r.status, 200)
  assert.match(r.body, /<title>Kage<\/title>/)
  assert.equal(r.headers['x-frame-options'], 'DENY')
  assert.equal((await call(port, 'GET', '/missing.js')).status, 404)
})

test('ping says it is the bridge, so kage app can tell it from another program on the port', async t => {
  const { port } = await setup(t)
  assert.deepEqual(JSON.parse((await call(port, 'GET', '/api/ping')).body), { app: 'kage-app-bridge' })
})

test('the hub being down gets 503, not a crash', async t => {
  const { port, hub, signIn } = await setup(t)
  const cookie = await signIn()
  hub.close()
  assert.equal((await call(port, 'GET', '/api/health', { cookie })).status, 503)
})

test('a hub reply that is not JSON gets 500, and the next request still works', async t => {
  let replies = 0
  const { port, signIn } = await setup(t, q => (replies++ === 0 ? 'not json' : { type: q.type, lines: ['ok'] }))
  const cookie = await signIn()
  assert.equal((await call(port, 'GET', '/api/health', { cookie })).status, 500)
  assert.equal((await call(port, 'GET', '/api/health', { cookie })).status, 200)
})

function act(port: number, action: string, body: string, headers: Record<string, string>): Promise<Reply> {
  return new Promise((done, fail) => {
    const req = request({ host: '127.0.0.1', port, method: 'POST', path: `/api/act/${action}`, headers: { host: `127.0.0.1:${port}`, 'content-type': 'application/json', ...headers } }, res => {
      let text = ''
      res.on('data', c => { text += c })
      res.on('end', () => done({ status: res.statusCode!, headers: res.headers, body: text }))
    })
    req.on('error', fail)
    req.end(body)
  })
}

test('an action from the app reaches the hub as the owner, with only its own fields', async t => {
  const { port, hub, signIn } = await setup(t, q => ({ type: q.type, ok: true }))
  const cookie = await signIn()
  const r = await act(port, 'tell', JSON.stringify({ key: 'C0TEST1:1.1', text: 'ship it', ownerKey: 'forged', type: 'quiesce' }), { cookie, origin: `http://127.0.0.1:${port}` })
  assert.equal(r.status, 200, r.body)
  assert.deepEqual(hub.asked, [{ type: 'tell', key: 'C0TEST1:1.1', text: 'ship it', via: 'app', ownerKey: KEY }])
  assert.ok(!r.body.includes(KEY))
})

test('an action from another page, with no session, or with a bad body never reaches the hub', async t => {
  const { port, hub, signIn } = await setup(t)
  const cookie = await signIn()
  const body = JSON.stringify({ key: 'dm', text: 'hi' })
  assert.equal((await act(port, 'tell', body, { cookie, origin: 'http://127.0.0.1:3000' })).status, 403)
  assert.equal((await act(port, 'tell', body, { cookie, origin: 'http://evil.example' })).status, 403)
  assert.equal((await act(port, 'tell', body, { cookie })).status, 403)
  assert.equal((await act(port, 'tell', body, { origin: `http://127.0.0.1:${port}` })).status, 401)
  assert.equal((await act(port, 'tell', 'not json', { cookie, origin: `http://127.0.0.1:${port}` })).status, 400)
  assert.equal((await act(port, 'tell', JSON.stringify({ key: 'dm' }), { cookie, origin: `http://127.0.0.1:${port}` })).status, 400)
  assert.equal((await act(port, 'tell', 'x'.repeat(70_000), { cookie, origin: `http://127.0.0.1:${port}` })).status, 413)
  assert.deepEqual(hub.asked.filter(q => q.type === 'tell'), [])
})

test('a signed-in page reads a chat through the hub as the owner, and with no session the hub is never asked', async t => {
  const { port, hub, signIn } = await setup(t, q => ({ type: q.type, session: 's1', entries: [], next: 9 }))
  assert.equal((await call(port, 'GET', '/api/chat?key=dm&after=4')).status, 401)
  const cookie = await signIn()
  const r = await call(port, 'GET', '/api/chat?key=dm&after=4', { cookie })
  assert.equal(r.status, 200, r.body)
  assert.deepEqual(JSON.parse(r.body), { type: 'chat', session: 's1', entries: [], next: 9 })
  await call(port, 'GET', '/api/chat?key=dm&before=8', { cookie })
  assert.deepEqual(hub.asked, [{ type: 'chat', key: 'dm', after: 4, ownerKey: KEY }, { type: 'chat', key: 'dm', before: 8, ownerKey: KEY }])
})

test("a chat read that the browser marks as from another page gets 403, so another local port's page cannot load it", async t => {
  const { port, hub, signIn } = await setup(t, q => ({ type: q.type, session: 's1', entries: [], next: 9 }))
  const cookie = await signIn()
  for (const site of ['same-site', 'cross-site', 'none']) assert.equal((await call(port, 'GET', '/api/chat?key=dm', { cookie, 'sec-fetch-site': site })).status, 403, site)
  assert.equal((await call(port, 'GET', '/api/chat?key=dm', { cookie, 'sec-fetch-site': 'same-origin' })).status, 200)
  assert.equal(hub.asked.length, 1)
})

test('a signed-in page reads the open cards and notes as the owner, and a read marked as from another page never reaches the hub', async t => {
  const { port, hub, signIn } = await setup(t, q => ({ type: q.type, rows: [] }))
  assert.equal((await call(port, 'GET', '/api/cards')).status, 401)
  const cookie = await signIn()
  assert.equal((await call(port, 'GET', '/api/cards', { cookie, 'sec-fetch-site': 'cross-site' })).status, 403)
  const r = await call(port, 'GET', '/api/cards', { cookie, 'sec-fetch-site': 'same-origin' })
  assert.deepEqual([r.status, JSON.parse(r.body)], [200, { type: 'cards', rows: [] }])
  assert.deepEqual(hub.asked, [{ type: 'cards', ownerKey: KEY }])
  assert.equal((await call(port, 'GET', '/api/notes', { cookie, 'sec-fetch-site': 'cross-site' })).status, 403)
  assert.equal((await call(port, 'GET', '/api/notes', { cookie })).status, 200)
  assert.deepEqual(hub.asked.at(-1), { type: 'notes', ownerKey: KEY })
  assert.equal((await call(port, 'GET', '/api/kagelet?name=dials', { cookie, 'sec-fetch-site': 'cross-site' })).status, 403)
  assert.equal((await call(port, 'GET', '/api/kagelet?name=dials', { cookie })).status, 200)
  assert.deepEqual(hub.asked.at(-1), { type: 'kageletInfo', name: 'dials', ownerKey: KEY })
})

function stream(port: number, cookie: string) {
  let text = ''
  const req = request({ host: '127.0.0.1', port, path: '/api/events', headers: { host: `127.0.0.1:${port}`, cookie } })
  const opened = new Promise<number>((done, fail) => {
    req.on('response', res => { res.setEncoding('utf8'); res.on('data', c => { text += c }); done(res.statusCode ?? 0) })
    req.on('error', fail)
  })
  req.end()
  const until = async (seen: (text: string) => boolean) => {
    for (let i = 0; i < 200 && !seen(text); i++) await new Promise(r => setTimeout(r, 10))
    return text
  }
  return { opened, until, close: () => req.destroy() }
}

test('a change in the hub reaches an open page over the event stream, without a reload', { timeout: 5_000 }, async t => {
  let state = 'quiet'
  const { port, hub, signIn } = await setup(t, q => (q.type === 'threads' ? { type: 'threads', rows: [{ key: 'C0TEST1:1.1', state }] } : { type: q.type, rows: [] }))
  const live = stream(port, await signIn())
  t.after(live.close)
  assert.equal(await live.opened, 200)
  assert.match(await live.until(s => s.includes('"quiet"')), /event: threads\ndata: \{"type":"threads","rows":\[\{"key":"C0TEST1:1.1","state":"quiet"\}\]\}\n\n/)
  state = 'working'
  assert.match(await live.until(s => s.includes('"working"')), /"state":"working"/)
  assert.deepEqual([...new Set(hub.asked.map(q => q.type))].sort(), ['connectors', 'jobs', 'threads', 'waiting'])
})

test('a hub answer that holds a secret reaches the event stream as an error, never as the secret', { timeout: 5_000 }, async t => {
  const { port, signIn } = await setup(t, q => ({ type: q.type, rows: [{ key: KEY }] }))
  const live = stream(port, await signIn())
  t.after(live.close)
  const text = await live.until(s => s.includes('event: connectors'))
  assert.match(text, /event: threads\ndata: \{"type":"threads","error":"the hub answered with something the page may not see"\}/)
  assert.ok(!text.includes(KEY))
})

test('the event stream needs a session', { timeout: 5_000 }, async t => {
  const { port, hub } = await setup(t)
  const live = stream(port, 'kage_app=1.abc.def')
  t.after(live.close)
  assert.equal(await live.opened, 401)
  assert.deepEqual(hub.asked, [])
})

test('only the owner terminal can stop the bridge', async t => {
  const { port, stops } = await setup(t)
  assert.equal((await call(port, 'POST', '/stop')).status, 401)
  assert.deepEqual(stops, [])
  assert.equal((await call(port, 'POST', '/stop', { authorization: `Bearer ${appToken(KEY)}` })).status, 200)
  assert.deepEqual(stops, [1])
})
