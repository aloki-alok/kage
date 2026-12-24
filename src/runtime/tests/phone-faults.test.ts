import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { findTailscale } from '../tailscale.ts'
import { call } from './app-bridge-setup.ts'
import { freePort, headersFor, HOST, until, world } from './phone-door-setup.ts'

type World = Awaited<ReturnType<typeof world>>

const quiet = (t: TestContext) => t.mock.method(console, 'error', () => {})
const routeUp = (w: World) => !!w.tailscale.served().TCP?.['8444']
const phoneGets = (port: number, cookie: string) => call(port, 'GET', '/api/cards', headersFor('GET', { cookie })).then(r => r.status, (e: NodeJS.ErrnoException) => e.code)
const held = (port: number) => new Promise<boolean>(done => {
  const probe = createServer()
  probe.once('error', () => done(true))
  probe.listen(port, '127.0.0.1', () => probe.close(() => done(false)))
})
const sleep = (ms: number) => new Promise(done => setTimeout(done, ms))

async function started(t: TestContext, extra: { watchMs?: number } = {}) {
  quiet(t)
  const port = await freePort()
  const w = await world(t, { phonePort: port, ...extra })
  return { w, port }
}

test('Off that cannot save still stays off', async t => {
  const { w, port } = await started(t)
  await w.on()
  const phone = await w.pair()
  w.clock.now += 5000
  t.after(() => chmodSync(w.dir, 0o700))
  chmodSync(w.dir, 0o500)
  const off = await w.owner('off')
  assert.deepEqual([off.status, off.body.on], [409, false])
  assert.match(off.body.refused, /turn on again/)
  assert.equal(await phoneGets(port, phone.cookie), 'ECONNREFUSED')
  assert.equal(routeUp(w), false)
})

test('a failed Off followed by a failed On keeps the port, and stop removes the route', async t => {
  const { w, port } = await started(t)
  await w.on()
  w.tailscale.set('refuse', 'no')
  await w.owner('off')
  const status = readFileSync(join(w.tailscale.dir, 'status'), 'utf8')
  w.tailscale.set('status', '{"BackendState":"Starting"}')
  assert.equal((await w.owner('on')).status, 409)
  assert.deepEqual([routeUp(w), await held(port)], [true, true])
  w.tailscale.unset('refuse')
  w.tailscale.set('status', status)
  w.stop()
  assert.equal(routeUp(w), false)
})

test('On that cannot save opens nothing', async t => {
  const { w, port } = await started(t)
  await w.on()
  const phone = await w.pair()
  await w.owner('off')
  mkdirSync(join(w.dir, 'phones.on.new', 'x'), { recursive: true })
  const on = await w.owner('on')
  assert.equal(on.status, 409)
  assert.match(on.body.refused, /could not save that, so phones stay off/)
  assert.equal(await phoneGets(port, phone.cookie), 'ECONNREFUSED')
  assert.equal(routeUp(w), false)
})

test('stop while Tailscale is still opening the route leaves no route', async t => {
  const { w } = await started(t)
  writeFileSync(w.tailscale.bin, readFileSync(w.tailscale.bin, 'utf8').replace("fs.appendFileSync(at('ran'), line + '\\n')", "if (line.includes('--bg')) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500)\n  fs.appendFileSync(at('ran'), line + '\\n')"))
  const asked = Promise.allSettled([w.owner('on')])
  await sleep(700)
  w.stop()
  await sleep(2000)
  await asked
  assert.equal(routeUp(w), false)
})

for (const refused of [false, true]) test(`a TCP forward that appears keeps the port held, removal ${refused ? 'refused' : 'working'}`, async t => {
  const { w, port } = await started(t, { watchMs: 50 })
  await w.on()
  const served = w.tailscale.served()
  if (refused) w.tailscale.set('refuse', 'no')
  w.tailscale.set('serve', JSON.stringify({ ...served, TCP: { ...served.TCP, 9999: { TCPForward: `127.0.0.1:${port}` } } }))
  await until(async () => /forward/.test((await w.owner('look')).body.problem ?? '') && routeUp(w) === refused)
  for (let sample = 0; sample < 20; sample++) {
    assert.equal(await held(port), true, `port free at sample ${sample}`)
    await sleep(37)
  }
  assert.equal(routeUp(w), refused)
  const look = (await w.owner('look')).body
  assert.equal(look.on, false)
  assert.match(look.problem, /forward/)
})

test('Off keeps the port while a changed route on 8444 still leads to it', async t => {
  const { w, port } = await started(t)
  await w.on()
  const served = w.tailscale.served()
  const [site] = Object.values(served.Web ?? {}) as { Handlers: object }[]
  w.tailscale.set('serve', JSON.stringify({ ...served, Web: { [HOST]: { Handlers: { ...site!.Handlers, '/notes': { Proxy: 'http://127.0.0.1:1' } } } } }))
  await w.owner('off')
  assert.deepEqual([routeUp(w), await held(port)], [true, true])
  assert.match((await w.owner('look')).body.problem, /could not remove/)
})

test('a start after phones were turned off removes the route that was left, and lets go of the port', async t => {
  const { w, port } = await started(t)
  await w.on()
  w.tailscale.set('refuse', 'no')
  await w.owner('off')
  w.stop()
  assert.equal(routeUp(w), true)
  w.tailscale.unset('refuse')
  await w.restart()
  await until(async () => !routeUp(w) && !await held(port))
})

test('a garbled record of the setup opens nothing', async t => {
  const { w, port } = await started(t)
  await w.on()
  const phone = await w.pair()
  w.stop()
  writeFileSync(join(w.dir, 'phones.on'), '{"wanted":')
  await w.restart()
  assert.equal((await w.owner('look')).body.wanted, false)
  assert.equal(await phoneGets(port, phone.cookie), 'ECONNREFUSED')
})

test('a rename that happened while phones were off or Kage was stopped is told', async t => {
  const { w } = await started(t)
  await w.on()
  await w.pair()
  await w.owner('off')
  w.tailscale.rename('desk.tail1.ts.net')
  const renamed = (await w.owner('on')).body
  assert.match(renamed.problem, /new address, https:\/\/desk\.tail1/)
  assert.equal(renamed.reason, 'moved')
  w.stop()
  w.tailscale.rename('third.tail1.ts.net')
  await w.restart()
  await until(async () => /new address, https:\/\/third\.tail1/.test((await w.owner('look')).body.problem ?? ''))
})

test('looking for Tailscale does not stop the bridge from answering', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-slow-bin-')), path = process.env.PATH
  writeFileSync(join(dir, 'tailscale'), '#!/bin/sh\nsleep 1\n', { mode: 0o755 })
  process.env.PATH = `${dir}${delimiter}${path}`
  t.after(() => { process.env.PATH = path })
  let ticked = false
  setTimeout(() => { ticked = true }, 100)
  assert.equal(await findTailscale(), 'tailscale')
  assert.equal(ticked, true)
})
