import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { request, type IncomingMessage } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appBridge } from '../app-bridge.ts'
import { appToken } from '../owner-key.ts'
import { call, fakeHub, KEY } from './app-bridge-setup.ts'

export const NAME = 'box.tail1.ts.net'
export const HOST = `${NAME}:8444`
export const ORIGIN = `https://${HOST}`
export const LOGIN = 'owner@example.com'
const AGENT = 'Mozilla/5.0 (iPhone)'

const STAND_IN = [
  '#!/bin/sh',
  'D=$(dirname "$0")',
  'case "$*" in',
  '  "status --json") cat "$D/status";;',
  '  "serve status --json") cat "$D/serve";;',
  '  "serve --bg --yes --https=8444 "*) echo "$*" >> "$D/ran"',
  '    [ -f "$D/refuse" ] && { cat "$D/refuse" >&2; exit 1; }',
  `    printf '{"TCP":{"8444":{"HTTPS":true}},"Web":{"${HOST}":{"Handlers":{"/":{"Proxy":"%s"}}}}}' "$5" > "$D/serve";;`,
  '  "serve --https=8444 off") echo "$*" >> "$D/ran"; echo "{}" > "$D/serve";;',
  '  *) echo "$*" >> "$D/ran"; exit 9;;',
  'esac',
].join('\n')

type Cleanup = { after: (f: () => void) => void }

function fakeTailscale(dir: string) {
  const bin = join(dir, 'tailscale')
  writeFileSync(bin, STAND_IN)
  chmodSync(bin, 0o755)
  writeFileSync(join(dir, 'status'), JSON.stringify({ BackendState: 'Running', Self: { DNSName: `${NAME}.`, UserID: 7 }, User: { 7: { LoginName: LOGIN } } }))
  writeFileSync(join(dir, 'serve'), '{}')
  const ran = () => existsSync(join(dir, 'ran')) ? readFileSync(join(dir, 'ran'), 'utf8').trim().split('\n') : []
  return { bin, ran, set: (file: 'status' | 'serve' | 'refuse', text: string) => writeFileSync(join(dir, file), text) }
}

type Sent = { cookie?: string; headers?: Record<string, string>; body?: unknown; without?: string[] }

function headersFor(method: string, sent: Sent) {
  const all: Record<string, string> = { host: HOST, 'tailscale-user-login': LOGIN, 'user-agent': AGENT, ...method !== 'GET' && { origin: ORIGIN }, ...sent.cookie && { cookie: sent.cookie }, ...sent.headers }
  for (const name of sent.without ?? []) delete all[name]
  return all
}

async function signIn(port: number) {
  const minted = await call(port, 'POST', '/mint', { authorization: `Bearer ${appToken(KEY)}` })
  const url = new URL((JSON.parse(minted.body) as { url: string }).url)
  return String((await call(port, 'GET', url.pathname + url.search)).headers['set-cookie']).split(';')[0]!
}

async function asked(port: number, cookie: string, verb: string, body: object) {
  const look = verb === 'look'
  const reply = await call(port, look ? 'GET' : 'POST', look ? '/api/phone' : `/api/phone/${verb}`, { cookie, origin: `http://127.0.0.1:${port}` }, look ? undefined : JSON.stringify(body))
  return { status: reply.status, body: JSON.parse(reply.body) }
}

export async function world(t: Cleanup, phonePort = 0) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-phone-'))
  const files = join(dir, 'files'), dist = join(dir, 'dist')
  mkdirSync(join(files, 'C0TEST1_1.1'), { recursive: true })
  mkdirSync(dist)
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Kage</title>')
  writeFileSync(join(files, 'C0TEST1_1.1', 'note.md'), 'saved words')
  const tailscale = fakeTailscale(dir), hub = fakeHub(dir, q => ({ type: q.type, ok: true }))
  const clock = { now: 1_000_000 }
  const start = () => appBridge({ port: 0, sock: hub.sock, ownerKey: KEY, dist, files, code: 'test-code', now: () => clock.now, eventsEveryMs: 20, beatEveryMs: 20, phone: { port: phonePort, bin: () => tailscale.bin } })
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
  function stream(cookie: string) {
    return new Promise<IncomingMessage>((done, fail) => {
      request({ host: '127.0.0.1', port: door, path: '/api/events', headers: headersFor('GET', { cookie }) }, res => { res.resume(); done(res) }).on('error', fail).end()
    })
  }
  async function restart() {
    bridge.close()
    bridge = start()
    port = await bridge.listening
    door = await bridge.phone ?? 0
    session = await signIn(port)
  }
  return { dir, hub, clock, tailscale, owner, phone, on, ask, claim, pair, stream, restart, door: () => door, computer: () => ({ port, session }) }
}
