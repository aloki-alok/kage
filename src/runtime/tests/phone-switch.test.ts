import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, writeFileSync } from 'node:fs'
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

const ON_AGAIN = /^serve --bg --yes --https=8444 http:\/\/127\.0\.0\.1:\d+$/
const settled = () => new Promise(done => setTimeout(done, 600))
const until = async (holds: () => unknown) => { while (!await holds()) await new Promise(done => setTimeout(done, 25)) }

test('a clean stop takes the route down, and the next start puts it back', async t => {
  quiet(t)
  const w = await world(t)
  await w.on()
  const phone = await w.pair()
  w.stop()
  assert.equal(w.tailscale.ran().at(-1), 'serve --https=8444 off')
  assert.equal(w.tailscale.served().TCP?.['8444'], undefined)
  await w.restart()
  await until(() => w.tailscale.served().TCP?.['8444'])
  assert.match(w.tailscale.ran().at(-1)!, ON_AGAIN)
  assert.equal((await w.phone('GET', '/api/cards', { cookie: phone.cookie })).status, 200)
})

for (const [what, serve] of Object.entries(OTHERS)) test(`a start with ${what} on 8444 opens nothing and says so`, async t => {
  quiet(t)
  const w = await world(t)
  await w.on()
  w.stop()
  w.tailscale.set('serve', JSON.stringify(serve))
  const before = w.tailscale.ran().length
  await w.restart()
  await until(async () => /8444/.test((await w.owner('look')).body.problem ?? ''))
  assert.equal(w.tailscale.ran().length, before)
})

test('a stop that cannot take the route down is told at the next start', async t => {
  quiet(t)
  const w = await world(t)
  await w.on()
  w.tailscale.set('refuse', 'no')
  w.stop()
  w.tailscale.unset('refuse')
  await w.restart()
  assert.match((await w.owner('look')).body.problem, /last stopped/)
})

test('a Tailscale that hangs delays neither stop nor start by more than a few seconds', { timeout: 30_000 }, async t => {
  quiet(t)
  const w = await world(t)
  await w.on()
  w.tailscale.set('hang', '')
  const stopping = Date.now()
  w.stop()
  assert.ok(Date.now() - stopping < 6000, `stop took ${Date.now() - stopping} ms`)
  const starting = Date.now()
  await w.listen()
  assert.ok(Date.now() - starting < 2000, `start took ${Date.now() - starting} ms`)
  w.tailscale.unset('hang')
})

test('when Tailscale is not ready at start, Kage opens the route once it is', async t => {
  quiet(t)
  const w = await world(t)
  await w.on()
  w.stop()
  w.tailscale.set('refuse', 'not yet')
  await w.restart()
  await until(async () => (await w.owner('look')).body.problem)
  w.tailscale.unset('refuse')
  await until(() => w.tailscale.served().TCP?.['8444'])
  await settled()
  assert.equal((await w.owner('look')).body.problem, undefined)
})

test('a stop while Kage is still starting leaves no listener behind', async t => {
  quiet(t)
  const w = await world(t, { phonePort: await freePort() })
  await w.on()
  w.stop()
  w.tailscale.set('slow', '')
  await w.listen()
  w.stop()
  await settled()
  await assert.rejects(w.phone('GET', '/api/cards'), /ECONNREFUSED/)
})

test('a taken local port leaves phones off and Tailscale untouched', async t => {
  quiet(t)
  const holder = createServer()
  await new Promise<void>(done => holder.listen(0, '127.0.0.1', done))
  t.after(() => { holder.close() })
  const w = await world(t, { phonePort: (holder.address() as AddressInfo).port })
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

test('Off shuts the door even when Kage cannot save that, and says it will open again', async t => {
  quiet(t)
  const w = await world(t)
  await w.on()
  const phone = await w.pair()
  t.after(() => chmodSync(w.dir, 0o700))
  chmodSync(w.dir, 0o500)
  const off = await w.owner('off')
  chmodSync(w.dir, 0o700)
  await assert.rejects(w.phone('GET', '/api/cards', { cookie: phone.cookie }), /ECONNREFUSED|ECONNRESET/)
  assert.equal(off.status, 409)
  assert.match(off.body.refused, /could not save.*next starts/)
  assert.equal(w.tailscale.ran().at(-1), 'serve --https=8444 off')
})

test('Remove shuts the phone out even when the list cannot be saved, and says so', { timeout: 10_000 }, async t => {
  quiet(t)
  const w = await world(t)
  await w.on()
  const phone = await w.pair(), stream = await w.stream(phone.cookie)
  const ended = new Promise(done => stream.once('close', () => done('closed')))
  t.after(() => chmodSync(w.dir, 0o700))
  chmodSync(w.dir, 0o500)
  const removed = await w.owner('remove', { id: phone.id })
  assert.equal(await Promise.race([ended, new Promise(done => setTimeout(done, 2000, 'still open'))]), 'closed')
  assert.equal((await w.phone('GET', '/api/cards', { cookie: phone.cookie })).status, 403)
  chmodSync(w.dir, 0o700)
  assert.equal(removed.status, 500)
  assert.match(removed.body.refused, /could not save/)
  assert.equal((await w.owner('remove', { id: phone.id })).status, 200)
  assert.deepEqual((await w.owner('look')).body.phones, [])
})

const RENAMED = 'desk.tail1.ts.net'

async function freePort() {
  const holder = createServer()
  await new Promise<void>(done => holder.listen(0, '127.0.0.1', done))
  const { port } = holder.address() as AddressInfo
  await new Promise(done => holder.close(done))
  return port
}

test('after the computer is renamed, Off still closes the route and On opens it under the new name', async t => {
  quiet(t)
  const w = await world(t, { phonePort: await freePort() })
  await w.on()
  w.tailscale.rename(RENAMED)
  assert.equal((await w.owner('off')).status, 200)
  assert.equal(w.tailscale.served().TCP?.['8444'], undefined)
  const again = await w.owner('on')
  assert.deepEqual([again.status, again.body.address], [200, `https://${RENAMED}:8444`])
  assert.ok(w.tailscale.served().Web?.[`${RENAMED}:8444`])
  assert.equal((await w.owner('off')).status, 200)
  assert.equal(w.tailscale.served().TCP?.['8444'], undefined)
})

test('On after a rename, with no Off, adds the new name to the route Kage made', async t => {
  quiet(t)
  const w = await world(t)
  await w.on()
  w.tailscale.rename(RENAMED)
  const again = await w.owner('on')
  assert.equal(again.status, 200, again.body.refused)
  assert.ok(w.tailscale.served().Web?.[`${RENAMED}:8444`])
})

test('a route under an old name that points elsewhere is never claimed', async t => {
  quiet(t)
  const w = await world(t)
  w.tailscale.set('serve', JSON.stringify(OTHERS['another route']))
  w.tailscale.rename(RENAMED)
  assert.equal((await w.owner('on')).status, 409)
  await w.owner('off')
  assert.deepEqual(w.tailscale.ran(), [])
})
