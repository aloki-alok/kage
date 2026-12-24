import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { freePort, inTurn, NAME, until, world } from './phone-door-setup.ts'

type World = Awaited<ReturnType<typeof world>>

const quiet = (t: TestContext) => t.mock.method(console, 'error', () => {})
const target = (w: World) => (w.tailscale.served().Web as Record<string, { Handlers: Record<string, { Proxy: string }> }> | undefined)?.[`${NAME}:8444`]?.Handlers['/']?.Proxy
const held = (port: number) => new Promise<boolean>(done => {
  const probe = createServer()
  probe.once('error', () => done(true))
  probe.listen(port, '127.0.0.1', () => probe.close(() => done(false)))
})
const sleep = (ms: number) => new Promise(done => setTimeout(done, ms))
const changes = (w: World) => w.tailscale.ran().length

test('a second Kage on the same port leaves the first one its route', async t => {
  quiet(t)
  const port = await freePort()
  const first = await world(t, { phonePort: port })
  await first.on()
  const second = await world(t, { phonePort: port, shares: first.tailscale.dir })
  const before = changes(first)
  const on = await second.owner('on')
  await sleep(500)
  assert.deepEqual([on.status, target(first), changes(first)], [409, `http://127.0.0.1:${port}`, before])
})

test('a second Kage picks its own port, keeps it, and leaves a route that leads to another port alone', async t => {
  quiet(t)
  const port = await freePort()
  const first = await world(t, { pick: inTurn(port, await freePort()) })
  await first.on()
  const second = await world(t, { pick: inTurn(port, await freePort()), shares: first.tailscale.dir })
  const before = changes(first)
  const on = await second.owner('on')
  assert.equal(on.status, 409)
  assert.match(on.body.refused, /perhaps another Kage, already uses port 8444/)
  await second.owner('off')
  assert.deepEqual([target(first), changes(first), (await first.owner('look')).body.on], [`http://127.0.0.1:${port}`, before, true])
  const own = () => (JSON.parse(readFileSync(join(second.dir, 'phones.on'), 'utf8')) as { port: number }).port
  const chosen = own()
  assert.notEqual(chosen, port)
  await first.owner('off')
  assert.equal((await second.owner('on')).status, 200)
  assert.deepEqual([own(), target(first)], [chosen, `http://127.0.0.1:${chosen}`])
})

test('Off under another account holds the port until the first account is back, also after a restart', async t => {
  quiet(t)
  const port = await freePort()
  const w = await world(t, { phonePort: port, watchMs: 100 })
  await w.on()
  w.tailscale.signInAs('other@example.com', 'box.tail2.ts.net')
  const off = await w.owner('off')
  assert.match(off.body.problem, /goes away when Tailscale is running and signed in as before/)
  assert.equal(await held(port), true)
  w.stop()
  await w.restart()
  await sleep(300)
  assert.equal(await held(port), true)
  w.tailscale.signInAs('owner@example.com', NAME)
  assert.equal(target(w), `http://127.0.0.1:${port}`)
  await until(async () => target(w) === undefined && !await held(port))
  await until(async () => (await w.owner('look')).body.problem === undefined)
})

test('turning phones on under a new account works while the old route waits', async t => {
  quiet(t)
  const port = await freePort()
  const w = await world(t, { phonePort: port })
  await w.on()
  w.tailscale.signInAs('other@example.com', 'box.tail2.ts.net')
  await w.owner('off')
  const on = await w.owner('on')
  assert.deepEqual([on.status, on.body.on, on.body.address], [200, true, 'https://box.tail2.ts.net:8444'])
  await w.owner('off')
  assert.equal(await held(port), true)
})

test('a damaged setup file says why phones are off', async t => {
  quiet(t)
  const w = await world(t, { phonePort: await freePort() })
  await w.on()
  w.stop()
  writeFileSync(join(w.dir, 'phones.on'), '{"wanted":')
  await w.restart()
  await until(async () => /could not read how phones were set up/.test((await w.owner('look')).body.problem ?? ''))
})

test('settings and On answer in time when Tailscale hangs', async t => {
  quiet(t)
  const w = await world(t, { phonePort: await freePort(), onMs: 1500 })
  await w.on()
  w.clock.now += 61_000
  w.tailscale.set('hang', '')
  let started = Date.now()
  const look = await w.owner('look')
  assert.ok(Date.now() - started < 2500, `look took ${Date.now() - started} ms`)
  assert.equal(look.body.on, false)
  await w.owner('off')
  started = Date.now()
  const on = await w.owner('on')
  assert.ok(Date.now() - started < 4000, `on took ${Date.now() - started} ms`)
  assert.equal(on.body.on, false)
  assert.match(on.body.problem, /still turning phones on/)
  w.tailscale.unset('hang')
})

test('the view says off when the computer can no longer take phones, even before the switch has checked', async t => {
  quiet(t)
  const w = await world(t, { phonePort: await freePort() })
  await w.on()
  const status = JSON.parse(readFileSync(join(w.tailscale.dir, 'status'), 'utf8')) as object
  w.tailscale.set('status', JSON.stringify({ ...status, TUN: false }))
  w.tailscale.set('serveHang', '')
  w.clock.now += 61_000
  const look = await w.owner('look')
  assert.deepEqual([look.body.on, /userspace/.test(look.body.problem)], [false, true])
})

test('stop removes a route made under an old name', async t => {
  quiet(t)
  const w = await world(t, { phonePort: await freePort() })
  await w.on()
  w.tailscale.rename('desk.tail1.ts.net')
  w.stop()
  assert.deepEqual(w.tailscale.served().TCP, {})
})

test('when another program takes the port and the old route cannot be removed, the owner reads that the old address may reach it', async t => {
  quiet(t)
  const port = await freePort()
  const w = await world(t, { phonePort: port })
  await w.on()
  w.tailscale.set('refuse', 'no')
  w.stop()
  const thief = createServer()
  await new Promise<void>(done => thief.listen(port, '127.0.0.1', done))
  t.after(() => thief.close())
  await w.restart()
  await until(async () => /old address may still reach that program\. Quit it/.test((await w.owner('look')).body.problem ?? ''))
  w.tailscale.unset('refuse')
  await until(async () => target(w) === undefined)
  await until(async () => (await w.owner('look')).body.problem === 'Another program on this computer uses the port Kage needs for phones.')
})

test('a second Kage does not take the port that another route still leads to', async t => {
  quiet(t)
  const port = await freePort()
  const first = await world(t, { pick: inTurn(port, await freePort()) })
  await first.on()
  first.tailscale.set('refuse', 'no')
  first.stop()
  const second = await world(t, { pick: inTurn(port, await freePort()), shares: first.tailscale.dir })
  await second.owner('on')
  assert.notEqual((JSON.parse(readFileSync(join(second.dir, 'phones.on'), 'utf8')) as { port: number }).port, port)
})

test('the same login in another tailnet is another account', async t => {
  quiet(t)
  const port = await freePort()
  const w = await world(t, { phonePort: port })
  await w.on()
  w.tailscale.signInAs('owner@example.com', 'box.tail9.ts.net')
  assert.match((await w.owner('off')).body.problem, /signed in as before/)
  assert.equal(await held(port), true)
})
