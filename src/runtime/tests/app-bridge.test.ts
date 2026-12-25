import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { join } from 'node:path'
import { appToken, readToken } from '../owner-key.ts'
import { KEY, call, setup, type Reply } from './app-bridge-setup.ts'

test('a page with no session, or a wrong one, gets 401 and the hub is never asked', async t => {
  const { port, hub } = await setup(t)
  assert.equal((await call(port, 'GET', '/api/health')).status, 401)
  assert.equal((await call(port, 'GET', '/api/health', { cookie: 'kage_app=1.abc.def' })).status, 401)
  assert.deepEqual(hub.asked, [])
})

test('an upload saves the file under the chat folder and answers with its ref, signed in only', async t => {
  const { port, signIn } = await setup(t)
  const cookie = await signIn()
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
  const host = `127.0.0.1:${port}`
  const up = await call(port, 'POST', '/api/upload?key=C0TEST1%3A1.1', { cookie, origin: `http://${host}`, 'x-file-name': encodeURIComponent('my shot.png'), 'content-type': 'image/png' }, png)
  assert.equal(up.status, 200)
  assert.deepEqual(JSON.parse(up.body), { ref: 'C0TEST1_1.1_/my_shot.png', name: 'my_shot.png', type: 'image/png', size: png.length })
  const got = await call(port, 'GET', '/api/file?ref=C0TEST1_1.1_%2Fmy_shot.png', { cookie })
  assert.equal(got.status, 200)
  const again = await call(port, 'POST', '/api/upload?key=C0TEST1%3A1.1', { cookie, origin: `http://${host}`, 'x-file-name': encodeURIComponent('my shot.png'), 'content-type': 'image/png' }, png)
  assert.equal(JSON.parse(again.body).ref, 'C0TEST1_1.1_/my_shot-2.png')
  assert.equal((await call(port, 'POST', '/api/upload?key=dm', { origin: `http://${host}` }, png)).status, 401)
  assert.equal((await call(port, 'POST', '/api/upload?key=dm', { cookie }, png)).status, 403)
})

test('a saved html file is served as a page the app can frame, scripts still off, and markdown as text', async t => {
  const { port, signIn } = await setup(t)
  const cookie = await signIn()
  const host = `127.0.0.1:${port}`
  const page = '<html><style>body{color:red}</style><script>alert(1)</script><h1>Report</h1></html>'
  const up = await call(port, 'POST', '/api/upload?key=C0TEST1%3A1.1', { cookie, origin: `http://${host}`, 'x-file-name': encodeURIComponent('report.html'), 'content-type': 'text/html' }, page)
  assert.equal(up.status, 200)
  const got = await call(port, 'GET', '/api/file?ref=C0TEST1_1.1_%2Freport.html', { cookie })
  assert.equal(got.status, 200)
  assert.match(String(got.headers['content-type']), /text\/html/)
  assert.equal(got.headers['x-frame-options'], 'SAMEORIGIN')
  assert.match(String(got.headers['content-security-policy']), /sandbox/)
  assert.doesNotMatch(String(got.headers['content-security-policy']), /allow-scripts/)
  assert.equal(got.headers['content-disposition'], undefined)
  const md = await call(port, 'POST', '/api/upload?key=C0TEST1%3A1.1', { cookie, origin: `http://${host}`, 'x-file-name': encodeURIComponent('notes.md'), 'content-type': 'text/markdown' }, '# Notes\nhello')
  assert.equal(md.status, 200)
  const notes = await call(port, 'GET', '/api/file?ref=C0TEST1_1.1_%2Fnotes.md', { cookie })
  assert.match(String(notes.headers['content-type']), /text\/plain/)
})

test('the app page may run its own sound cleaner, and still no script from a string', async t => {
  const { port, signIn } = await setup(t)
  const page = await call(port, 'GET', '/', { cookie: await signIn() })
  const scripts = String(page.headers['content-security-policy']).split('; ').find(p => p.startsWith('script-src'))
  assert.equal(scripts, "script-src 'self' 'wasm-unsafe-eval'")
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
  assert.deepEqual(JSON.parse((await call(port, 'GET', '/api/ping')).body), { app: 'kage-app-bridge', code: 'test-code' })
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

test('every message and answer typed in the app here says it came from the computer', async t => {
  const { port, hub, signIn } = await setup(t, q => ({ type: q.type, ok: true }))
  const cookie = await signIn()
  const sent = { tell: { key: 'mac:a1', text: 'go' }, discuss: { key: 'C0TEST1:1.1', text: 'go' }, start: { text: 'go' }, verdict: { id: 'abcde', behavior: 'allow' }, inbox: { thread: 'C0TEST1:1.1', when: '2026-12-09T08:00:00.000Z', action: 'answer', text: 'yes' } }
  for (const [name, body] of Object.entries(sent)) assert.equal((await act(port, name, JSON.stringify(body), { cookie, origin: `http://127.0.0.1:${port}` })).status, 200, name)
  assert.deepEqual(hub.asked.map(q => [q.type, (q as { onComputer?: true }).onComputer]), Object.keys(sent).map(name => [name, true]))
})

test('an action from the app reaches the hub as the owner, with only its own fields', async t => {
  const { port, hub, signIn } = await setup(t, q => ({ type: q.type, ok: true }))
  const cookie = await signIn()
  const r = await act(port, 'tell', JSON.stringify({ key: 'C0TEST1:1.1', text: 'ship it', ownerKey: 'forged', type: 'quiesce' }), { cookie, origin: `http://127.0.0.1:${port}` })
  assert.equal(r.status, 200, r.body)
  assert.deepEqual(hub.asked, [{ type: 'tell', key: 'C0TEST1:1.1', text: 'ship it', onComputer: true, via: 'app', ownerKey: KEY }])
  assert.ok(!r.body.includes(KEY))
})

test('a thread action from the app reaches the hub as the owner, and a refusal from the hub comes back as 403', async t => {
  const { port, hub, signIn } = await setup(t, q => (q.action === 'archive' && q.key === 'dm' ? { type: 'thread', refused: 'the main chat cannot be archived' } : { type: 'thread', text: 'ok' }))
  const cookie = await signIn()
  const headers = { cookie, origin: `http://127.0.0.1:${port}` }
  const ok = await act(port, 'thread', JSON.stringify({ key: 'C0TEST1:1.1', action: 'archive', ownerKey: 'forged' }), headers)
  assert.equal(ok.status, 200, ok.body)
  assert.deepEqual(hub.asked.at(-1), { type: 'thread', key: 'C0TEST1:1.1', action: 'archive', via: 'app', ownerKey: KEY })
  const no = await act(port, 'thread', JSON.stringify({ key: 'dm', action: 'archive' }), headers)
  assert.deepEqual([no.status, JSON.parse(no.body).refused], [403, 'the main chat cannot be archived'])
  assert.equal((await act(port, 'thread', JSON.stringify({ key: 'dm', action: 'drop' }), headers)).status, 400)
  assert.equal((await act(port, 'thread', JSON.stringify({ key: 'dm', action: 'pin' }), { origin: headers.origin })).status, 401)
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

test('an open event stream tells the hub the app is watching', { timeout: 5_000 }, async t => {
  const { port, hub, signIn } = await setup(t, q => ({ type: q.type, rows: [] }))
  const cookie = await signIn()
  const live = stream(port, cookie)
  t.after(live.close)
  assert.equal(await live.opened, 200)
  await live.until(s => s.includes('event: threads'))
  assert.ok(hub.asked.some(q => q.type === 'threads' && q.watching === true))
})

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

test('a quiet stream keeps beating, so a page can tell a live stream from a dead one', { timeout: 5_000 }, async t => {
  const { port, signIn } = await setup(t, q => ({ type: q.type, rows: [] }))
  const live = stream(port, await signIn())
  t.after(live.close)
  assert.equal(await live.opened, 200)
  const beats = (text: string) => text.split('event: beat\ndata: {').length - 1
  assert.ok(beats(await live.until(s => beats(s) >= 3)) >= 3)
})

test('each beat names the build of the page being served, and a new build shows on the open stream', { timeout: 5_000 }, async t => {
  const { port, signIn, dist } = await setup(t, q => ({ type: q.type, rows: [] }))
  writeFileSync(join(dist, '.built-from'), 'build-one')
  const live = stream(port, await signIn())
  t.after(live.close)
  assert.equal(await live.opened, 200)
  assert.match(await live.until(s => s.includes('build-one')), /event: beat\ndata: \{"build":"build-one"\}\n\n/)
  writeFileSync(join(dist, '.built-from'), 'build-two')
  assert.match(await live.until(s => s.includes('build-two')), /\{"build":"build-two"\}/)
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


test('settings are read and saved only by the signed-in app, and the hub gets the owner key, never one the page sent', async t => {
  const { port, hub, signIn } = await setup(t, q => (q.type === 'settings' ? { type: 'settings', owner: { name: 'Sam' } } : { type: q.type, ok: true }))
  assert.equal((await call(port, 'GET', '/api/settings')).status, 401)
  const cookie = await signIn()
  const got = await call(port, 'GET', '/api/settings', { cookie })
  assert.deepEqual([got.status, JSON.parse(got.body).owner], [200, { name: 'Sam' }])
  assert.deepEqual(hub.asked.at(-1), { type: 'settings', ownerKey: KEY })
  assert.equal((await call(port, 'GET', '/api/settings', { cookie, 'sec-fetch-site': 'cross-site' })).status, 403)
  const headers = { cookie, origin: `http://127.0.0.1:${port}` }
  const saved = await act(port, 'settings-save', JSON.stringify({ name: 'Sam', channel: 'app', notifications: true, ownerKey: 'forged' }), headers)
  assert.equal(saved.status, 200, saved.body)
  assert.deepEqual(hub.asked.at(-1), { type: 'settings-save', name: 'Sam', channel: 'app', notifications: true, via: 'app', ownerKey: KEY })
  assert.equal((await act(port, 'settings-save', JSON.stringify({ name: 'Sam', token: 'x' }), headers)).status, 400)
  assert.equal((await act(port, 'settings-save', JSON.stringify({ name: 'Sam' }), { origin: headers.origin })).status, 401)
  assert.equal((await act(port, 'settings-save', JSON.stringify({ name: 'Sam' }), { cookie, origin: 'http://evil.example' })).status, 403)
})

test('the away action reaches the hub as the existing away command', async t => {
  const { port, hub, signIn } = await setup(t)
  const headers = { cookie: await signIn(), origin: `http://127.0.0.1` + ':' + port }
  await act(port, 'away', JSON.stringify({ on: false }), headers)
  assert.deepEqual(hub.asked.at(-1), { type: 'away', back: true, via: 'app', ownerKey: KEY })
  await act(port, 'away', JSON.stringify({ on: true, minutes: 30 }), headers)
  assert.deepEqual(hub.asked.at(-1), { type: 'away', minutes: 30, via: 'app', ownerKey: KEY })
})

test('a saved token never reaches the page: an answer holding the owner key is refused', async t => {
  const { port, signIn } = await setup(t, q => ({ type: q.type, owner: { name: KEY } }))
  const r = await call(port, 'GET', '/api/settings', { cookie: await signIn() })
  assert.equal(r.status, 502)
})

test('a search reaches the hub with the owner key only for a signed-in page of the app itself', async t => {
  const h = await setup(t, q => ({ type: q.type, hits: [], more: false }))
  assert.equal((await call(h.port, 'GET', '/api/search?q=walnut')).status, 401)
  const cookie = await h.signIn()
  assert.equal((await call(h.port, 'GET', '/api/search?q=walnut', { cookie, 'sec-fetch-site': 'cross-site' })).status, 403)
  assert.deepEqual(h.hub.asked.filter(q => q.type === 'search'), [])
  assert.equal((await call(h.port, 'GET', '/api/search?q=walnut', { cookie })).status, 200)
  assert.deepEqual(h.hub.asked.filter(q => q.type === 'search'), [{ type: 'search', query: 'walnut', ownerKey: KEY }])
})

async function until(done: () => boolean) {
  for (let i = 0; !done(); i++) {
    assert.ok(i < 200, 'it did not happen within 2 seconds')
    await new Promise(next => setTimeout(next, 10))
  }
}

test('a newer search from the same app, or a closed page, drops the hub question of the older one', async t => {
  const dropped: string[] = []
  const h = await setup(t, (q, gone) => {
    if (q.query === 'quick') return { type: q.type, hits: [], more: false }
    gone?.(() => dropped.push(String(q.query)))
    return undefined
  })
  const cookie = await h.signIn()
  const older = call(h.port, 'GET', '/api/search?q=older', { cookie })
  await until(() => h.hub.asked.some(q => q.query === 'older'))
  assert.equal((await call(h.port, 'GET', '/api/search?q=quick', { cookie })).status, 200)
  await until(() => dropped.includes('older'))
  assert.equal(JSON.parse((await older).body).partial, true)
  const page = new AbortController()
  const closed = fetch(`http://127.0.0.1:${h.port}/api/search?q=closed`, { headers: { cookie }, signal: page.signal }).catch(() => 'closed')
  await until(() => h.hub.asked.some(q => q.query === 'closed'))
  page.abort()
  assert.equal(await closed, 'closed')
  await until(() => dropped.includes('closed'))
})

test('permissions are listed and removed only for a signed-in page, with the owner key and an id', async t => {
  const h = await setup(t, q => ({ type: q.type, rows: [], text: 'removed' }))
  const host = `127.0.0.1:${h.port}`, post = (cookie: string | undefined, body: object) => call(h.port, 'POST', '/api/act/permission-remove', { ...cookie && { cookie }, origin: `http://${host}`, 'content-type': 'application/json' }, Buffer.from(JSON.stringify(body)))
  assert.equal((await call(h.port, 'GET', '/api/permissions')).status, 401)
  assert.equal((await post(undefined, { id: 'trust:T1' })).status, 401)
  const cookie = await h.signIn()
  assert.equal((await post(cookie, { id: 7 })).status, 400)
  assert.equal(h.hub.asked.length, 0)
  assert.equal((await call(h.port, 'GET', '/api/permissions', { cookie })).status, 200)
  assert.equal((await post(cookie, { id: 'trust:T1' })).status, 200)
  assert.deepEqual(h.hub.asked.map(q => [q.type, q.id, q.ownerKey]), [['permissions', undefined, KEY], ['permission-remove', 'trust:T1', KEY]])
})

test('an action the hub takes too long to answer is not called undone: it may have happened', async t => {
  const { port, signIn } = await setup(t, () => undefined)
  const cookie = await signIn()
  const sent = await act(port, 'tell', JSON.stringify({ key: 'dm', text: 'hi' }), { cookie, origin: `http://127.0.0.1:${port}` })
  assert.deepEqual([sent.status, JSON.parse(sent.body).code], [504, 'no-answer'])
})
