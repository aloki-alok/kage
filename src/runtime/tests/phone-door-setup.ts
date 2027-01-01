import { randomInt } from 'node:crypto'
import { after } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request, type IncomingMessage } from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appBridge } from '../app-bridge.ts'
import { appToken } from '../owner-key.ts'
import type { PushPost } from '../phone-push.ts'
import { call, fakeHub, KEY } from './app-bridge-setup.ts'

export const NAME = 'box.tail1.ts.net'
export const HOST = `${NAME}:8444`
export const ORIGIN = `https://${HOST}`
export const LOGIN = 'owner@example.com'
const AGENT = 'Mozilla/5.0 (iPhone)'

const STAND_IN = `#!${process.execPath}
const fs = require('node:fs'), path = require('node:path')
const profile = () => Object.keys(read('status').User ?? {})[0]
const at = file => path.join(__dirname, file !== 'serve' || [undefined, '7'].includes(profile()) ? file : 'serve ' + profile())
const read = file => fs.existsSync(at(file)) ? JSON.parse(fs.readFileSync(at(file), 'utf8')) : {}
const args = process.argv.slice(2), line = args.join(' ')
if (fs.existsSync(at('hang'))) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30000)
if (line === 'status --json') {
  if (fs.existsSync(at('slow'))) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400)
  process.stdout.write(fs.readFileSync(at('status'), 'utf8'))
} else if (line === 'serve status --json' && fs.existsSync(at('serveHang'))) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30000)
else if (line === 'serve status --json') process.stdout.write(JSON.stringify(read('serve')))
else {
  fs.appendFileSync(at('ran'), line + '\\n')
  if (fs.existsSync(at('refuse'))) { process.stderr.write(fs.readFileSync(at('refuse'), 'utf8')); process.exit(1) }
  const serve = read('serve'), key = read('status').Self.DNSName.replace(/\\.$/, '') + ':8444'
  if (line.startsWith('serve --bg --yes --https=8444 ')) {
    serve.TCP = { ...serve.TCP, 8444: { HTTPS: true } }
    serve.Web = { ...serve.Web, [key]: { Handlers: { '/': { Proxy: args.at(-1) } } } }
  } else if (line === 'serve --https=8444 off') {
    if (!serve.Web?.[key]) { process.stderr.write('handler does not exist'); process.exit(1) }
    delete serve.Web[key]
    delete serve.TCP[8444]
  } else process.exit(9)
  fs.writeFileSync(at('serve') + '.new', JSON.stringify(serve))
  fs.renameSync(at('serve') + '.new', at('serve'))
}
`

const PATIENCE_MS = 10_000
const LINGER_MS = 5000

after(() => {
  setTimeout(() => {
    console.error(`something kept this test file alive ${LINGER_MS} ms after its last test: a listener, a socket or a timer was not closed`)
    process.exit(1)
  }, LINGER_MS).unref()
})

export async function until(holds: () => unknown) {
  const deadline = Date.now() + PATIENCE_MS
  while (!await holds()) {
    assert.ok(Date.now() < deadline, `still not true after ${PATIENCE_MS} ms: ${holds}`)
    await new Promise(done => setTimeout(done, 25))
  }
}

export function soon<T>(work: Promise<T>, what: string): Promise<T> {
  let timer: NodeJS.Timeout
  const late = new Promise<never>((_, fail) => { timer = setTimeout(fail, PATIENCE_MS, new Error(`${what} did not happen within ${PATIENCE_MS} ms`)) })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

const BELOW_OUTGOING_PORTS = { from: 20_000, count: 12_000 }
export async function freePort(tries = 50): Promise<number> {
  const port = BELOW_OUTGOING_PORTS.from + randomInt(BELOW_OUTGOING_PORTS.count), holder = createServer()
  const free = await new Promise<boolean>(done => holder.once('error', () => done(false)).listen(port, '127.0.0.1', () => done(true)))
  if (free) await new Promise(done => holder.close(done))
  if (!free && !tries) throw new Error('no free port for the test')
  return free ? port : freePort(tries - 1)
}

type Cleanup = { after: (f: () => void) => void }

const userId = (login: string, name: string) => login === LOGIN && name.endsWith('.tail1.ts.net') ? 7 : [...`${login} ${name.replace(/^[^.]+/, '')}`].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 1_000_003, 8)

export function fakeTailscale(dir: string, fresh: boolean) {
  const bin = join(dir, 'tailscale')
  const status = (login: string, name: string, id: number) => writeFileSync(join(dir, 'status'), JSON.stringify({ BackendState: 'Running', TUN: true, Self: { DNSName: `${name}.`, UserID: id, TailscaleIPs: ['100.64.0.1'] }, User: { [id]: { LoginName: login } } }))
  const signInAs = (login: string, name: string) => status(login, name, userId(login, name))
  const rename = (name: string) => status(LOGIN, name, userId(LOGIN, NAME))
  if (fresh) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(bin, STAND_IN)
    chmodSync(bin, 0o755)
    rename(NAME)
    writeFileSync(join(dir, 'serve'), '{}')
  }
  const ran = () => existsSync(join(dir, 'ran')) ? readFileSync(join(dir, 'ran'), 'utf8').trim().split('\n') : []
  const served = () => JSON.parse(readFileSync(join(dir, 'serve'), 'utf8')) as { TCP?: Record<string, unknown>; Web?: Record<string, unknown> }
  return { dir, bin, ran, rename, signInAs, served, set: (file: 'serve' | 'status' | 'refuse' | 'slow' | 'hang' | 'serveHang', text: string) => writeFileSync(join(dir, file), text), unset: (file: 'refuse' | 'hang') => rmSync(join(dir, file)) }
}

type Sent = { cookie?: string; headers?: Record<string, string>; body?: unknown; without?: string[] }

export function headersFor(method: string, sent: Sent) {
  const all: Record<string, string> = { host: HOST, 'tailscale-user-login': LOGIN, 'x-forwarded-for': '100.64.0.2', 'user-agent': AGENT, ...method !== 'GET' && { origin: ORIGIN }, ...sent.cookie && { cookie: sent.cookie }, ...sent.headers }
  for (const name of sent.without ?? []) delete all[name]
  return all
}

export async function signIn(port: number) {
  const minted = await call(port, 'POST', '/mint', { authorization: `Bearer ${appToken(KEY)}` })
  const url = new URL((JSON.parse(minted.body) as { url: string }).url)
  return String((await call(port, 'GET', url.pathname + url.search)).headers['set-cookie']).split(';')[0]!
}

export async function asked(port: number, cookie: string, verb: string, body: object) {
  const look = verb === 'look'
  const reply = await call(port, look ? 'GET' : 'POST', look ? '/api/phone' : `/api/phone/${verb}`, { cookie, origin: `http://127.0.0.1:${port}` }, look ? undefined : JSON.stringify(body))
  return { status: reply.status, body: JSON.parse(reply.body) }
}

function folders() {
  const dir = mkdtempSync(join(tmpdir(), 'kage-phone-'))
  const files = join(dir, 'files'), dist = join(dir, 'dist')
  mkdirSync(join(files, 'C0TEST1_1.1'), { recursive: true })
  mkdirSync(dist)
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Kage</title>')
  mkdirSync(join(dist, 'assets'))
  writeFileSync(join(dist, 'assets', 'app.js'), 'page code')
  writeFileSync(join(files, 'C0TEST1_1.1', 'note.md'), 'saved words')
  return { dir, files, dist }
}

type Door = { at: () => number }

function requests({ at }: Door) {
  function stream(cookie: string) {
    return new Promise<IncomingMessage>((done, fail) => {
      request({ host: '127.0.0.1', port: at(), path: '/api/events', headers: headersFor('GET', { cookie }) }, res => { res.resume(); done(res) }).on('error', fail).end()
    })
  }
  function begin(cookie: string) {
    const req = request({ host: '127.0.0.1', port: at(), path: '/api/events', headers: headersFor('GET', { cookie }) })
    req.on('error', () => {}).end()
    return req
  }
  function send(cookie: string, path: string) {
    const req = request({ host: '127.0.0.1', port: at(), method: 'POST', path, headers: { ...headersFor('POST', { cookie }), 'transfer-encoding': 'chunked' } })
    const status = new Promise<number>((done, fail) => req.on('response', res => { res.resume(); done(res.statusCode!) }).on('error', fail))
    return { req, status }
  }
  return { stream, begin, send }
}

export function inTurn(...ports: number[]) {
  let drawn = 0
  return () => ports[drawn++ % ports.length]!
}

type World = { phonePort?: number; pick?: () => number; watchMs?: number; onMs?: number; shares?: string; noApp?: boolean; alertMs?: number; post?: PushPost; hub?: (q: Record<string, unknown>) => object; talk?: Parameters<typeof appBridge>[0]['talk'] }

export async function world(t: Cleanup, { phonePort, pick, watchMs = 100_000, onMs = 10_000, shares, noApp = false, alertMs = 100_000, post, hub: says = q => ({ type: q.type, ok: true }), talk }: World = {}) {
  const { dir, files, dist } = folders()
  const tailscale = fakeTailscale(shares ?? join(dir, 'tailscale-home'), shares === undefined), hub = fakeHub(dir, says)
  const clock = { now: 1_000_000 }, free = [await freePort(), await freePort(), await freePort()]
  const start = () => appBridge({ port: 0, sock: hub.sock, ownerKey: KEY, dist, files, code: 'test-code', now: () => clock.now, eventsEveryMs: 20, beatEveryMs: 20, phone: { ...phonePort ? { port: phonePort } : { pick: pick ?? inTurn(...free) }, bin: () => noApp ? undefined : tailscale.bin, retryMs: 100, watchMs, onMs, alertMs, ...post && { post } }, ...talk && { talk } })
  let bridge = start(), port = await bridge.listening, door = 0
  t.after(() => { bridge.close(); hub.close() })

  let session = await signIn(port)
  const owner = (verb: string, body: object = {}) => asked(port, session, verb, body)
  const phone = (method: string, path: string, sent: Sent = {}) =>
    call(door, method, path, headersFor(method, sent), sent.body === undefined ? undefined : typeof sent.body === 'string' ? sent.body : JSON.stringify(sent.body))

  async function on() {
    const reply = await owner('on')
    assert.equal(reply.status, 200, JSON.stringify(reply.body))
    door = Number(tailscale.ran().at(-1)!.split(':').at(-1))
    return reply
  }
  async function ask() {
    const reply = await phone('POST', '/api/pair/ask')
    return JSON.parse(reply.body) as { state: string; secret: string; number: string }
  }
  const claim = (secret: string) => phone('POST', '/api/pair/claim', { body: { secret } })
  async function pair() {
    await owner('open')
    const asked = await ask()
    await owner('allow', { number: asked.number })
    const claimed = await claim(asked.secret)
    const set = String(claimed.headers['set-cookie'])
    const phones = (await owner('look')).body.phones as { id: string; name: string }[]
    return { cookie: set.split(';')[0]!, set, id: phones.at(-1)!.id }
  }
  const stop = () => bridge.close()
  async function listen() {
    bridge = start()
    port = await bridge.listening
  }
  async function restart() {
    bridge.close()
    await listen()
    door = await bridge.phone ?? 0
    session = await signIn(port)
  }
  return { dir, hub, clock, tailscale, owner, phone, on, ask, claim, pair, ...requests({ at: () => door }), stop, listen, restart, door: () => door, computer: () => ({ port, session }) }
}
