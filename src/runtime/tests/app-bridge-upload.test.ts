import { test } from 'node:test'
import assert from 'node:assert/strict'
import { connect } from 'node:net'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Parts } from '../talk/line.ts'
import { call, setup } from './app-bridge-setup.ts'

const limits = { requestMs: 300, uploadMs: 2_000, stallMs: 500 }

type Send = { path: string; headers?: Record<string, string>; bytes: number; everyMs: number; stopAfter?: number }

function trickle(port: number, { path, headers = {}, bytes, everyMs, stopAfter = bytes }: Send) {
  return new Promise<{ status: number; body: string; afterMs: number }>(done => {
    const started = Date.now()
    let got = '', sent = 0, tick: NodeJS.Timeout | undefined
    const socket = connect(port, '127.0.0.1', () => {
      const lines = Object.entries({ host: `127.0.0.1:${port}`, 'content-length': String(bytes), ...headers }).map(([k, v]) => `${k}: ${v}`)
      socket.write(`POST ${path} HTTP/1.1\r\n${lines.join('\r\n')}\r\n\r\n`)
      tick = setInterval(() => { if (sent < stopAfter) { sent++; socket.write('x') } }, everyMs)
    })
    const finish = () => {
      clearInterval(tick)
      socket.destroy()
      const [head = '', body = ''] = got.split('\r\n\r\n')
      done({ status: Number(head.split(' ')[1] ?? 0), body, afterMs: Date.now() - started })
    }
    socket.setEncoding('utf8')
    socket.on('data', chunk => { got += chunk; if (sent === bytes) finish() })
    socket.on('error', () => socket.destroy())
    socket.on('close', finish)
  })
}

async function signedIn(t: Parameters<typeof setup>[0]) {
  const bridge = await setup(t, undefined, undefined, undefined, limits)
  const cookie = await bridge.signIn()
  return { ...bridge, headers: { cookie, origin: `http://127.0.0.1:${bridge.port}` } }
}

const UPLOAD = '/api/upload?key=dm'
const noFile = async (port: number, cookie: string) => (await call(port, 'GET', '/api/file?ref=dm_%2Ffile', { cookie })).status

test('an upload that keeps moving arrives, although it takes longer than any other request may', { timeout: 8_000 }, async t => {
  const { port, headers } = await signedIn(t)
  const r = await trickle(port, { path: UPLOAD, headers, bytes: 10, everyMs: 100 })
  assert.equal(r.status, 200, r.body)
  assert.ok(r.afterMs > limits.requestMs * 2, `took ${r.afterMs}ms`)
  assert.match(r.body, /"size":10/)
})

test('an upload that stops moving is dropped, and nothing is saved', { timeout: 8_000 }, async t => {
  const { port, headers } = await signedIn(t)
  const r = await trickle(port, { path: UPLOAD, headers, bytes: 10, everyMs: 50, stopAfter: 3 })
  assert.equal(r.status, 408, r.body)
  assert.ok(r.afterMs >= limits.stallMs && r.afterMs < limits.uploadMs, `took ${r.afterMs}ms`)
  assert.equal(await noFile(port, headers.cookie), 404)
})

test('an upload that drips past the whole upload limit is dropped', { timeout: 8_000 }, async t => {
  const { port, headers } = await signedIn(t)
  let limitPassed = false
  setTimeout(() => { limitPassed = true }, limits.uploadMs).unref()
  const r = await trickle(port, { path: UPLOAD, headers, bytes: 1_000, everyMs: 100 })
  assert.equal(r.status, 408, r.body)
  assert.ok(limitPassed, `cut before the upload limit, after ${r.afterMs}ms`)
  assert.ok(r.afterMs < limits.uploadMs + 1_000, `took ${r.afterMs}ms`)
})

test('a slow action is still cut at the short limit, and the hub is never asked', { timeout: 8_000 }, async t => {
  const { port, hub, headers } = await signedIn(t)
  const r = await trickle(port, { path: '/api/act/tell', headers, bytes: 1_000, everyMs: 50 })
  assert.equal(r.status, 408, r.body)
  assert.ok(r.afterMs < limits.uploadMs, `took ${r.afterMs}ms`)
  assert.deepEqual(hub.asked, [])
})

test('a stranger gets no long limit: a refused upload that keeps sending is closed at the short one', { timeout: 8_000 }, async t => {
  const { port, headers } = await signedIn(t)
  const strangers: Record<string, string>[] = [{}, { origin: headers.origin }, { cookie: headers.cookie, origin: 'http://evil.example' }, { ...headers, host: 'evil.example' }]
  for (const sent of strangers) {
    const r = await trickle(port, { path: UPLOAD, headers: sent, bytes: 1_000, everyMs: 50 })
    assert.ok([401, 403, 421].includes(r.status), String(r.status))
    assert.ok(r.afterMs >= limits.requestMs - 50 && r.afterMs < limits.uploadMs, `took ${r.afterMs}ms`)
  }
})

test('headers that drip in are cut at the short limit', { timeout: 8_000 }, async t => {
  const { port } = await signedIn(t)
  const started = Date.now()
  const got = await new Promise<string>(done => {
    let text = ''
    const socket = connect(port, '127.0.0.1', () => socket.write('POST /api/upload?key=dm HTTP/1.1\r\n'))
    const tick = setInterval(() => socket.write('x'), 50)
    socket.setEncoding('utf8')
    socket.on('data', chunk => { text += chunk })
    socket.on('error', () => socket.destroy())
    socket.on('close', () => { clearInterval(tick); done(text) })
  })
  assert.match(got, /^HTTP\/1\.1 408/)
  assert.ok(Date.now() - started < limits.uploadMs)
})

test('speech from a slow phone arrives whole, although it takes longer than any other request may', { timeout: 8_000 }, async t => {
  const heard: number[] = []
  const parts = {
    hear: async (pcm: Buffer) => { heard.push(pcm.length); return '' }, speak: async function* () {}, cap: { full: () => false, add: () => {} },
    desk: { recent: [], open: [], sessions: () => [], news: async () => undefined },
    brain: { say: async () => '', forget: () => {}, used: () => ({ answers: 0, read: 0, reused: 0, wrote: 0 }), close: () => {} },
  } as unknown as Parts
  const bridge = await setup(t, undefined, undefined, undefined, limits, { room: mkdtempSync(join(tmpdir(), 'kage-talk-')), settings: () => ({ talk: {}, name: 'kage' }), open: async () => parts })
  const headers = { cookie: await bridge.signIn(), origin: `http://127.0.0.1:${bridge.port}` }
  assert.equal(bridge.talking(), false)
  assert.equal((await call(bridge.port, 'POST', '/api/talk/start?key=app:1&talk=talk-0001', headers)).status, 200)
  assert.equal(bridge.talking(), true, 'an update waits for this call')
  const r = await trickle(bridge.port, { path: '/api/talk/turn?key=app:1&talk=talk-0001', headers, bytes: 10, everyMs: 100 })
  assert.equal(r.status, 200, r.body)
  assert.deepEqual(heard, [10])
  const stalled = await trickle(bridge.port, { path: '/api/talk/turn?key=app:1&talk=talk-0001', headers, bytes: 10, everyMs: 50, stopAfter: 3 })
  assert.equal(stalled.status, 408, stalled.body)
})
