import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { phonesMayBeReachable } from '../phone-store.ts'
import { freePort, inTurn, NAME, until, world } from './phone-door-setup.ts'

type Served = { Web?: Record<string, { Handlers: Record<string, { Proxy: string }> }> }
type Door = Awaited<ReturnType<typeof world>>

const sleep = (ms: number) => new Promise(done => setTimeout(done, ms))
const target = (w: Door) => (w.tailscale.served() as Served).Web?.[`${NAME}:8444`]?.Handlers['/']?.Proxy
const quiet = (t: TestContext) => t.mock.method(console, 'error', () => {})
const serving = (port: number) => JSON.stringify({ TCP: { 8444: { HTTPS: true } }, Web: { [`${NAME}:8444`]: { Handlers: { '/': { Proxy: `http://127.0.0.1:${port}` } } } } })

const DAMAGE = {
  empty: (file: string) => writeFileSync(file, ''),
  'half written': (file: string) => writeFileSync(file, '{"wanted":'),
  missing: (file: string) => rmSync(file),
  'in the old format': (file: string) => writeFileSync(file, '{"wanted":false,"left":true}'),
}

async function lostSetup(t: TestContext, damage: (file: string) => void) {
  quiet(t)
  const port = await freePort()
  const w = await world(t, { pick: inTurn(port, await freePort()), watchMs: 100 })
  await w.on()
  w.tailscale.set('refuse', 'no')
  w.stop()
  w.tailscale.unset('refuse')
  damage(join(w.dir, 'phones.on'))
  await w.restart()
  await sleep(500)
  return { w, port }
}

for (const [kind, damage] of Object.entries(DAMAGE)) test(`setup file ${kind} with the old route up: On says which port it goes to, and the owner can replace it`, async t => {
  const { w, port } = await lostSetup(t, damage)
  const refused = await w.owner('on')
  assert.deepEqual([refused.status, refused.body.reason, refused.body.heldPort], [409, 'route-held', port])
  assert.match(refused.body.refused, new RegExp(`local port ${port}.*its phones stop working`))
  assert.equal(target(w), `http://127.0.0.1:${port}`)
  const look = await w.owner('look')
  assert.deepEqual([look.body.reason, look.body.heldPort], ['route-held', port])
  assert.equal((await w.owner('on', { replace: true, port })).status, 200)
  assert.notEqual(target(w), `http://127.0.0.1:${port}`)
  assert.equal((await w.owner('look')).body.on, true)
})

test('replace changes nothing when the route is no longer the one the owner was shown', async t => {
  const { w, port } = await lostSetup(t, DAMAGE.missing)
  assert.equal((await w.owner('on')).body.heldPort, port)
  w.tailscale.set('serve', serving(4000))
  const before = w.tailscale.ran().length
  const again = await w.owner('on', { replace: true, port })
  assert.deepEqual([again.status, again.body.heldPort], [409, 4000])
  assert.deepEqual([target(w), w.tailscale.ran().length], ['http://127.0.0.1:4000', before])
})

test('without the port the owner was shown, replace does nothing', async t => {
  const { w, port } = await lostSetup(t, DAMAGE.missing)
  for (const body of [{ replace: true }, { port }, { replace: 'yes', port }]) assert.equal((await w.owner('on', body)).status, 409, JSON.stringify(body))
  assert.equal(target(w), `http://127.0.0.1:${port}`)
})

test('a paired phone cannot turn phones on or replace a route', async t => {
  quiet(t)
  const w = await world(t, { phonePort: await freePort() })
  await w.on()
  const phone = await w.pair(), before = w.tailscale.ran().length
  const reply = await w.phone('POST', '/api/phone/on', { cookie: phone.cookie, body: { replace: true, port: 4000 } })
  assert.deepEqual([reply.status, w.tailscale.ran().length], [403, before])
})

test('a damaged setup file still counts as phones maybe reachable', async t => {
  quiet(t)
  const w = await world(t, { phonePort: await freePort() })
  w.stop()
  writeFileSync(join(w.dir, 'phones.on'), '{')
  assert.equal(phonesMayBeReachable(w.dir), true)
})

test('switching to another Tailscale account and back asks no phone to be added again', async t => {
  quiet(t)
  const w = await world(t, { phonePort: await freePort(), watchMs: 100 })
  await w.on()
  const phone = await w.pair()
  w.tailscale.signInAs('other@example.com', 'box.tail2.ts.net')
  await until(async () => /new address/.test((await w.owner('look')).body.problem ?? ''))
  w.tailscale.signInAs('owner@example.com', NAME)
  w.clock.now += 61_000
  await until(async () => (await w.owner('look')).body.problem === undefined)
  assert.equal((await w.phone('GET', '/api/cards', { cookie: phone.cookie })).status, 200)
})

test('a userspace Tailscale takes the route down, and a stopped one leaves it', async t => {
  quiet(t)
  const port = await freePort()
  const w = await world(t, { phonePort: port, watchMs: 100 })
  await w.on()
  const signedIn = { Self: { DNSName: `${NAME}.`, UserID: 7, TailscaleIPs: ['100.64.0.1'] }, User: { 7: { LoginName: 'owner@example.com' } } }
  w.tailscale.set('status', JSON.stringify({ BackendState: 'Stopped', ...signedIn }))
  await sleep(600)
  assert.equal(target(w), `http://127.0.0.1:${port}`)
  w.tailscale.set('status', JSON.stringify({ BackendState: 'Running', TUN: false, ...signedIn }))
  await until(() => target(w) === undefined)
})

test('a route Kage cannot read is still removed after Off, once it can', async t => {
  quiet(t)
  const port = await freePort()
  const w = await world(t, { phonePort: port, watchMs: 100 })
  await w.on()
  const served = JSON.stringify(w.tailscale.served())
  w.tailscale.set('serve', '[]')
  await sleep(500)
  await w.owner('off')
  w.tailscale.set('serve', served)
  await until(() => target(w) === undefined)
})

const STALE = {
  'Tailscale signed out, then Kage quit': async (w: Door) => {
    w.tailscale.set('status', JSON.stringify({ BackendState: 'NeedsLogin' }))
    w.tailscale.set('serve', '{}')
    w.stop()
    w.tailscale.signInAs('owner@example.com', NAME)
  },
  'the disk was full at Off': async (w: Door) => {
    chmodSync(w.dir, 0o500)
    await w.owner('off')
    w.stop()
    chmodSync(w.dir, 0o700)
  },
  'the disk was full at quit': async (w: Door) => {
    chmodSync(w.dir, 0o500)
    w.stop()
    chmodSync(w.dir, 0o700)
  },
}

for (const [how, leaveRecord] of Object.entries(STALE)) test(`a record that outlived its route (${how}) does not cost a second Kage its route`, async t => {
  quiet(t)
  const first = await world(t)
  t.after(() => chmodSync(first.dir, 0o700))
  await first.on()
  await leaveRecord(first)
  const second = await world(t, { shares: first.tailscale.dir })
  await second.on()
  const route = target(second), removals = () => second.tailscale.ran().filter(line => line.endsWith(' off')).length, before = removals()
  await first.restart()
  await sleep(500)
  assert.deepEqual([target(second), removals()], [route, before])
})

test('reason and heldPort come only with the held-route sentence', async t => {
  const { w } = await lostSetup(t, DAMAGE.missing)
  await w.owner('on')
  writeFileSync(join(w.dir, 'phones.json'), 'x')
  const look = (await w.owner('look')).body
  assert.match(look.problem, /list of phones is damaged/)
  assert.deepEqual([look.reason, look.heldPort], [undefined, undefined])
})

test('Off on a tagged computer says what is true there, and leaves the address', async t => {
  quiet(t)
  const w = await world(t, { watchMs: 100 })
  await w.on()
  const route = target(w)
  w.tailscale.set('status', JSON.stringify({ BackendState: 'Running', TUN: true, Self: { DNSName: `${NAME}.`, Tags: ['tag:box'], TailscaleIPs: ['100.64.0.1'] } }))
  const off = await w.owner('off')
  assert.match(off.body.refused, /tagged in Tailscale.*tailscale serve --https=8444 off/)
  assert.equal(target(w), route)
})
