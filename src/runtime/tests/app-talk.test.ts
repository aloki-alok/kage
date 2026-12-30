import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { appRoute } from '../../core/app-contract.ts'
import { call, setup } from './app-bridge-setup.ts'
import { mkdtempSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appTalk } from '../talk/index.ts'
import type { Parts } from '../talk/line.ts'

test('only the signed-in app itself may talk', async t => {
  const { port, signIn } = await setup(t)
  const cookie = await signIn(), origin = `http://127.0.0.1:${port}`
  assert.equal((await call(port, 'POST', '/api/talk/start?key=dm&talk=talk-0001', { origin })).status, 401)
  assert.equal((await call(port, 'POST', '/api/talk/start?key=dm&talk=talk-0001', { cookie })).status, 403)
  assert.equal((await call(port, 'POST', '/api/talk/start?key=dm&talk=talk-0001', { cookie, origin: 'http://evil.test' })).status, 403)
  assert.equal((await call(port, 'POST', '/api/talk/start?key=dm&talk=talk-0001', { cookie, origin })).status, 404)
})

test('a talk step needs a post, a known name, a chat to start in and a sane cut', () => {
  const at = (method: string, path: string) => { const r = appRoute(method, path, '127.0.0.1:1', 1); return r.kind === 'refuse' ? r.status : r.kind }
  assert.equal(at('POST', '/api/talk/mark?talk=talk-0001&what=played&ms=12'), 'talk')
  assert.equal(at('POST', '/api/talk/mark?talk=talk-0001&what=anything&ms=12'), 400)
  assert.equal(at('POST', '/api/talk/mark?talk=talk-0001&what=played&ms=soon'), 400)
  assert.equal(at('POST', '/api/talk/start?key=dm&talk=talk-0001'), 'talk')
  assert.equal(at('POST', '/api/talk/turn?talk=talk-0001&cut=early'), 'talk')
  assert.equal(at('POST', '/api/talk/turn?talk=talk-0001&cut=12'), 'talk')
  assert.equal(at('POST', '/api/talk/news'), 400)
  assert.equal(at('GET', '/api/talk/start?key=dm&talk=talk-0001'), 405)
  assert.equal(at('POST', '/api/talk/start?talk=talk-0001'), 400)
  assert.equal(at('POST', '/api/talk/turn?talk=talk-0001&cut=x'), 400)
  assert.equal(at('POST', '/api/talk/check?host=my-pc'), 'talk')
  assert.equal(at('POST', '/api/talk/check?host=-oProxyCommand=x'), 400)
  assert.equal(at('POST', '/api/talk/dance'), 404)
})

const silentParts = (over: Partial<Parts> = {}) => ({
  hear: async () => 'check the server', speak: async function* () {}, cap: { full: () => false, add: () => {} },
  desk: { recent: [], open: { waiting: [], cards: [], reaches: [] }, sessions: () => [], news: async () => undefined },
  brain: { say: async () => '', forget: () => {}, fresh: () => {}, used: () => ({ answers: 0, read: 0, reused: 0, wrote: 0 }), close: () => {} }, ...over,
}) as unknown as Parts

async function calls(t: TestContext) {
  const opened: (true | undefined)[] = [], heard: string[] = []
  const talk = appTalk({ room: mkdtempSync(join(tmpdir(), 'kage-talk-')), ask: async () => { throw new Error('unused') }, settings: () => ({ talk: {}, name: 'kage' }), open: async (_key, _note, _log, onComputer) => { opened.push(onComputer); return silentParts({ hear: async () => { heard.push('turn'); return '' } }) } })
  const server = createServer((req, res) => { const u = new URL(req.url!, 'http://x'); void talk.handle(req, res, u.pathname.slice(1) as 'start' | 'turn', u.searchParams, u.searchParams.has('here') || undefined) })
  t.after(() => { talk.close(); server.close() })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  return { opened, heard, port: (server.address() as AddressInfo).port }
}

test('a call knows whether it was started on the computer or on a phone', async t => {
  const { opened, port } = await calls(t)
  await call(port, 'POST', '/start?key=dm&talk=talk-0001&here=1')
  await call(port, 'POST', '/start?key=dm&talk=talk-0002')
  assert.deepEqual(opened, [true, undefined])
})

test('a call from the app window on this computer says so', async t => {
  const opened: (true | undefined)[] = []
  const { port, signIn } = await setup(t, undefined, undefined, undefined, undefined, { room: mkdtempSync(join(tmpdir(), 'kage-talk-')), settings: () => ({ talk: {}, name: 'kage' }), open: async (_key, _note, _log, onComputer) => { opened.push(onComputer); return silentParts() } })
  await call(port, 'POST', '/api/talk/start?key=dm&talk=talk-0001', { cookie: await signIn(), origin: `http://127.0.0.1:${port}` })
  assert.deepEqual(opened, [true])
})

test('a phone cannot speak in a call that the computer started', async t => {
  const { heard, port } = await calls(t)
  await call(port, 'POST', '/start?key=dm&talk=talk-0001&here=1')
  assert.match((await call(port, 'POST', '/turn?talk=talk-0001', {}, 'ab')).body, /gone/)
  assert.deepEqual(heard, [])
  await call(port, 'POST', '/turn?talk=talk-0001&here=1', {}, 'ab')
  assert.deepEqual(heard, ['turn'])
})

test('a removed phone ends its own call, and no other one', async t => {
  const ended: string[] = []
  const parts = {
    hear: async () => '', speak: async function* () {}, cap: { full: () => false, add: () => {} },
    desk: { recent: [], open: [], sessions: () => [], news: async () => undefined },
    brain: { say: async () => '', forget: () => { ended.push('ended') }, used: () => ({ answers: 0, read: 0, reused: 0, wrote: 0 }), close: () => {} },
  } as unknown as Parts
  const talk = appTalk({ room: mkdtempSync(join(tmpdir(), 'kage-talk-')), ask: async () => { throw new Error('unused') }, settings: () => ({ talk: {}, name: 'kage' }), open: async () => parts })
  const server = createServer((req, res) => { void talk.handle(req, res, 'start', new URL(req.url!, 'http://x').searchParams, undefined) })
  t.after(() => { talk.close(); server.close() })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  const port = (server.address() as AddressInfo).port
  await call(port, 'POST', '/api/talk/start?key=dm&talk=talk-0001')
  talk.stop('talk-0002')
  assert.deepEqual(ended, [])
  talk.stop('talk-0001')
  assert.deepEqual(ended, ['ended'])
})

test('a caller that left before the answer starts no talk', async t => {
  let opened = 0
  const talk = appTalk({ room: mkdtempSync(join(tmpdir(), 'kage-talk-')), ask: async () => { throw new Error('unused') }, settings: () => ({ talk: {}, name: 'kage' }), open: async () => { opened++; throw new Error('voice is off') } })
  let handled: Promise<unknown> | undefined
  const server = createServer((req, res) => {
    handled = talk.handle(req, res, 'start', new URL(req.url!, 'http://x').searchParams, undefined)
    req.on('end', () => res.destroy())
  })
  t.after(() => { talk.close(); server.close() })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  await assert.rejects(call((server.address() as AddressInfo).port, 'POST', '/api/talk/start?key=dm&talk=talk-0001'))
  await handled
  assert.equal(opened, 0)
})
