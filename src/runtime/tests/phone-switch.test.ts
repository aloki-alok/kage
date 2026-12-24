import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { connect, createServer, type AddressInfo } from 'node:net'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { HOST, world } from './phone-door-setup.ts'

const quiet = (t: { mock: { method: (o: Console, m: 'error', f: () => void) => unknown } }) => t.mock.method(console, 'error', () => {})

test('phones are off until the owner turns them on, and off again closes the door', async t => {
  quiet(t)
  const w = await world(t)
  assert.equal((await w.owner('look')).body.on, false)
  assert.equal((await w.owner('open')).status, 409)
  const on = await w.on()
  assert.deepEqual([on.body.on, on.body.address], [true, `https://${HOST}`])
  assert.deepEqual(w.tailscale.ran(), [`serve --bg --yes --https=8444 http://127.0.0.1:${w.door()}`])
  const phone = await w.pair(), stream = await w.stream(phone.cookie)
  const ended = new Promise(done => stream.once('close', done))
  const off = await w.owner('off')
  await ended
  assert.equal(off.body.on, false)
  assert.equal(w.tailscale.ran().at(-1), 'serve --https=8444 off')
  await assert.rejects(w.phone('GET', '/api/cards', { cookie: phone.cookie }), /ECONNREFUSED|ECONNRESET/)
})

test('the door listens on this computer alone', async t => {
  quiet(t)
  const w = await world(t)
  await w.on()
  const outside = Object.values(networkInterfaces()).flatMap(a => a ?? []).find(a => a.family === 'IPv4' && !a.internal)
  if (!outside) return t.skip('no other address on this computer')
  const reached = await new Promise(done => connect({ host: outside.address, port: w.door() }, () => done('reached')).on('error', () => done('refused')))
  assert.equal(reached, 'refused')
})

const OTHERS = {
  'another route': { TCP: { 8444: { HTTPS: true } }, Web: { [HOST]: { Handlers: { '/': { Proxy: 'http://127.0.0.1:3000' } } } } },
  'a raw forward': { TCP: { 8444: { TCPForward: '127.0.0.1:22' } } },
  'a foreground serve': { Foreground: { abc: { TCP: { 8444: { HTTPS: true } } } } },
  'Funnel on': { AllowFunnel: { [HOST]: true } },
}

for (const [what, serve] of Object.entries(OTHERS)) test(`with ${what} on 8444 Kage refuses and changes nothing`, async t => {
  quiet(t)
  const w = await world(t)
  w.tailscale.set('serve', JSON.stringify(serve))
  const reply = await w.owner('on')
  assert.equal(reply.status, 409)
  assert.match(reply.body.refused, /8444/)
  assert.deepEqual(w.tailscale.ran(), [])
  assert.equal((await w.owner('look')).body.on, false)
})

test('turning off leaves a port that someone else took', async t => {
  quiet(t)
  const w = await world(t)
  await w.on()
  w.tailscale.set('serve', JSON.stringify(OTHERS['another route']))
  await w.owner('off')
  assert.equal(w.tailscale.ran().length, 1)
})

test('when Tailscale refuses, phones stay off and the approval link is passed on', async t => {
  quiet(t)
  const w = await world(t)
  w.tailscale.set('refuse', 'Serve is not enabled. To enable, visit:\n\n  https://login.tailscale.com/f/serve?node=abc\n')
  const reply = await w.owner('on')
  assert.equal(reply.status, 409)
  const look = (await w.owner('look')).body
  assert.deepEqual([look.on, look.link], [false, 'https://login.tailscale.com/f/serve?node=abc'])
})

test('phones that were on are on again after a restart, with no Tailscale change', async t => {
  quiet(t)
  const w = await world(t)
  await w.on()
  const phone = await w.pair()
  await w.restart()
  assert.equal((await w.phone('GET', '/api/cards', { cookie: phone.cookie })).status, 200)
  assert.equal(w.tailscale.ran().length, 1)
})

test('a taken local port leaves phones off and Tailscale untouched', async t => {
  quiet(t)
  const holder = createServer()
  await new Promise<void>(done => holder.listen(0, '127.0.0.1', done))
  t.after(() => { holder.close() })
  const w = await world(t, (holder.address() as AddressInfo).port)
  const reply = await w.owner('on')
  assert.equal(reply.status, 409)
  assert.deepEqual(w.tailscale.ran(), [])
})

test('a damaged list lets nobody in and is not written over', async t => {
  quiet(t)
  const w = await world(t)
  await w.on()
  const phone = await w.pair()
  writeFileSync(join(w.dir, 'phones.json'), '{"version":1,"devices":"no"}')
  assert.equal((await w.phone('GET', '/api/cards', { cookie: phone.cookie })).status, 403)
  await w.owner('open')
  const asked = await w.ask()
  await w.owner('allow', { number: asked.number })
  assert.equal((await w.claim(asked.secret)).status, 403)
  assert.match((await w.owner('look')).body.problem, /damaged/)
})

test('the computer renames a phone and can turn one away', async t => {
  quiet(t)
  const w = await world(t)
  await w.on()
  const phone = await w.pair()
  assert.deepEqual((await w.owner('rename', { id: phone.id, name: 'Work phone' })).body.phones.map((p: { name: string }) => p.name), ['Work phone'])
  assert.equal((await w.owner('rename', { id: phone.id, name: '   ' })).status, 400)
  await w.owner('open')
  const asked = await w.ask()
  const [waiting] = (await w.owner('look')).body.pairing.waiting
  await w.owner('deny', { id: waiting.id })
  assert.equal(JSON.parse((await w.claim(asked.secret)).body).state, 'refused')
})
