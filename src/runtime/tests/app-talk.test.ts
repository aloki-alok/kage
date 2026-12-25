import { test } from 'node:test'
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

test('a removed phone ends its own call, and no other one', async t => {
  const ended: string[] = []
  const parts = {
    hear: async () => '', speak: async function* () {}, cap: { full: () => false, add: () => {} },
    desk: { recent: [], open: [], sessions: () => [], news: async () => undefined },
    brain: { say: async () => '', forget: () => { ended.push('ended') }, used: () => ({ answers: 0, read: 0, reused: 0, wrote: 0 }), close: () => {} },
  } as unknown as Parts
  const talk = appTalk({ room: mkdtempSync(join(tmpdir(), 'kage-talk-')), ask: async () => { throw new Error('unused') }, settings: () => ({ talk: {}, name: 'kage' }), open: async () => parts })
  const server = createServer((req, res) => { void talk.handle(req, res, 'start', new URL(req.url!, 'http://x').searchParams) })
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
    handled = talk.handle(req, res, 'start', new URL(req.url!, 'http://x').searchParams)
    req.on('end', () => res.destroy())
  })
  t.after(() => { talk.close(); server.close() })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  await assert.rejects(call((server.address() as AddressInfo).port, 'POST', '/api/talk/start?key=dm&talk=talk-0001'))
  await handled
  assert.equal(opened, 0)
})
