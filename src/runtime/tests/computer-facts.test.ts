import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computerFacts } from '../computer-facts.ts'
import { call, setup } from './app-bridge-setup.ts'

test('the facts are free space, disk size and whole days since the last restart', async () => {
  const facts = await computerFacts({ disk: async () => ({ bavail: 10, blocks: 100, bsize: 4096 }), uptime: () => 2.9 * 86_400, macFree: async () => NaN })
  assert.deepEqual(facts, { freeBytes: 40_960, totalBytes: 409_600, upDays: 2 })
})

test('on a Mac the free space is the number macOS itself shows, and the plain number when that fails', async () => {
  const disk = async () => ({ bavail: 10, blocks: 100, bsize: 4096 }), uptime = () => 0
  assert.equal((await computerFacts({ disk, uptime, macFree: async () => 90_000 })).freeBytes, 90_000)
  for (const macFree of [async () => { throw new Error('no osascript') }, async () => NaN, async () => 0]) assert.equal((await computerFacts({ disk, uptime, macFree })).freeBytes, 40_960)
})

test('a disk that cannot be read leaves its numbers out and keeps the rest', async () => {
  const facts = await computerFacts({ disk: async () => { throw new Error('EIO') }, macFree: async () => 90_000, uptime: () => 86_400 })
  assert.deepEqual(facts, { upDays: 1 })
})

test('only a signed-in app reads the facts, and the hub is not asked', async t => {
  const { port, hub, signIn } = await setup(t)
  assert.equal((await call(port, 'GET', '/api/facts')).status, 401)
  const cookie = await signIn()
  assert.equal((await call(port, 'POST', '/api/facts', { cookie })).status, 405)
  assert.equal((await call(port, 'GET', '/api/facts', { cookie, 'sec-fetch-site': 'cross-site' })).status, 403)
  const got = await call(port, 'GET', '/api/facts', { cookie })
  assert.equal(got.status, 200)
  assert.ok((JSON.parse(got.body) as { totalBytes: number }).totalBytes > 0)
  assert.deepEqual(hub.asked, [])
})
