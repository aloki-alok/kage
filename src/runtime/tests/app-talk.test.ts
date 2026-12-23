import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appRoute } from '../../core/app-contract.ts'
import { call, setup } from './app-bridge-setup.ts'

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
