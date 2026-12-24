import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ownerOf, type Facts } from '../src/core/ownership.ts'
import { intact } from '../src/runtime/core-files.ts'
import { put, world, type World } from './fake-bundle.ts'

const agents = (w: World) => join(w.home, '.config', 'systemd', 'user')
const units = (w: World) => existsSync(agents(w)) ? readdirSync(agents(w)).sort() : []
const current = (w: World) => join(w.support, 'current')
const clear = (w: World) => writeFileSync(join(w.home, 'service-calls'), '')

const NOTHING: Facts = { checkout: false, foreignService: false, hub: 'none', current: false, record: false, settings: false, chosen: false }

test('A: one function names who owns the Kage on this computer', () => {
  const cases: [Partial<Facts>, string][] = [
    [{}, 'none'], [{ current: true }, 'ours'], [{ record: true, settings: true }, 'ours'], [{ current: true, hub: 'ours' }, 'ours'],
    [{ checkout: true, current: true }, 'theirs'], [{ foreignService: true, record: true }, 'theirs'], [{ hub: 'other', record: true, chosen: true }, 'theirs'],
    [{ settings: true }, 'unclear'], [{ settings: true, chosen: true }, 'none'],
  ]
  for (const [facts, owner] of cases) assert.equal(ownerOf({ ...NOTHING, ...facts }), owner, JSON.stringify(facts))
})

test('A1: a first open that was cut off never takes over a terminal hub that answers later', async () => {
  const w = world()
  mkdirSync(join(w.support, 'versions'), { recursive: true })
  writeFileSync(join(w.support, 'first-install'), '')
  put(join(w.home, 'hub-up'), '')
  assert.deepEqual(await w.open(), { kind: 'terminal' })
  assert.deepEqual(units(w), [])
  assert.equal(w.calls(), '')
})

test('A2: settings with no owner in sight install nothing until the person says so', async () => {
  const w = world()
  put(join(w.home, '.config', 'kage', 'kage.db'), 'chats')
  await assert.rejects(w.open(), { message: 'Kage is already set up on this computer.' })
  assert.equal(existsSync(w.support), false)
  assert.equal(w.calls(), '')
  assert.equal((await w.open({ chosen: true })).kind, 'core')
  assert.equal(readFileSync(join(w.home, '.config', 'kage', 'kage.db'), 'utf8'), 'chats')
  assert.equal((await w.open()).kind, 'core')
})

test('A2: choosing this app never starts a second hub while one holds the lock', async () => {
  const w = world()
  put(join(w.home, '.config', 'kage', 'config.json'), '{"version":1}')
  await assert.rejects(w.open({ chosen: true, locked: async () => true }), /still running/)
  assert.doesNotMatch(w.calls(), /enable|start|bootstrap/)
})

test('A3: the service file of a checkout on a disk that is not there is never touched', async () => {
  const w = world()
  const unit = join(agents(w), 'kage-kagetestonly.service'), text = 'ExecStart="/usr/bin/node" "/Volumes/absent-disk/kage/hub.ts"\n'
  put(unit, text)
  assert.deepEqual(await w.open({ chosen: true }), { kind: 'terminal' })
  assert.equal(readFileSync(unit, 'utf8'), text)
  assert.equal(existsSync(w.support), false)
})

test('A4: after a rename our service moves to the new name, and only one is left', async () => {
  const w = world()
  await w.open()
  put(join(current(w), 'src', 'cli', 'config.ts'), "if (process.argv[3] === 'name') console.log('kagerenamed1')")
  rmSync(join(w.home, 'hub-up'))
  clear(w)
  assert.equal((await w.open()).kind, 'core')
  assert.deepEqual(units(w), ['kage-kagerenamed1.service'])
  assert.match(w.calls(), /disable --now kage-kagetestonly\.service/)
  assert.match(w.calls(), /enable --now kage-kagerenamed1\.service/)
})

describe('B: damage', () => {
  test('a file that lost its right to run is copied again', async () => {
    const w = world()
    await w.open()
    chmodSync(join(current(w), 'service.sh'), 0o644)
    assert.equal(intact(current(w)), false)
    rmSync(join(w.home, 'hub-up'))
    assert.equal((await w.open()).kind, 'core')
    assert.equal(statSync(join(current(w), 'service.sh')).mode & 0o111, 0o111)
  })
  test('a core that looks whole but does not come up is copied again once, then gives up', async () => {
    const w = world()
    await w.open()
    writeFileSync(join(current(w), 'hub.ts'), 'BAD')
    rmSync(join(w.home, 'hub-up'))
    put(join(w.home, 'hub-stays-down'), '')
    w.steps.length = 0
    await assert.rejects(w.open({ waitMs: 300 }), { message: 'Kage did not start. Press Try again.' })
    assert.equal(readFileSync(join(current(w), 'hub.ts'), 'utf8'), 'hub')
    assert.equal(w.steps.filter(s => s === 'Putting Kage in place').length, 1)
  })
  test('nothing is replaced under a hub that runs and answers', async () => {
    const w = world()
    await w.open()
    rmSync(join(current(w), 'hub.ts'))
    clear(w)
    assert.deepEqual(await w.open(), { kind: 'terminal' })
    assert.equal(existsSync(join(current(w), 'hub.ts')), false)
    assert.equal(w.calls(), '')
  })
})

test('C: an older app never replaces a newer core', async () => {
  const w = world('2.0.0')
  await w.open()
  rmSync(join(current(w), 'hub.ts'))
  rmSync(join(w.home, 'hub-up'))
  put(join(w.bundle, 'package.json'), JSON.stringify({ version: '1.0.0' }))
  clear(w)
  await assert.rejects(w.open(), { message: 'Get the newest Kage app.' })
  assert.equal(readlinkSync(current(w)), join('versions', '2.0.0'))
  assert.equal(existsSync(join(current(w), 'hub.ts')), false)
  assert.equal(w.calls(), '')
  put(join(w.home, 'hub-up'), '')
  await assert.rejects(w.open(), { message: 'Get the newest Kage app.' })
})

const opener = (w: World) => new Promise<string>((done, failed) => {
  const at = { bundle: w.bundle, support: w.support, envFile: w.envFile, env: w.env }
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    const { existsSync } = await import('node:fs')
    const { prepare } = await import(${JSON.stringify(new URL('../src/runtime/desktop-start.ts', import.meta.url).href)})
    const got = await prepare({ ...${JSON.stringify(at)}, waitMs: 5_000, locked: async () => false, answers: async () => existsSync(${JSON.stringify(join(w.home, 'hub-up'))}), say: s => console.log(s) })
    console.log(got.kind)
  `])
  let out = '', err = ''
  child.stdout.on('data', b => { out += b })
  child.stderr.on('data', b => { err += b })
  child.on('exit', code => code === 0 ? done(out) : failed(new Error(err)))
})

test('F: of two opens at once, one does the work and the other waits, then opens', async () => {
  const w = world()
  const said = await Promise.all([opener(w), opener(w)])
  assert.equal(said.join('').match(/Putting Kage in place/g)?.length, 1, said.join('---'))
  assert.equal(w.calls().match(/enable --now/g)?.length, 1)
  for (const one of said) assert.match(one, /core\n$/)
  assert.deepEqual(readdirSync(join(w.support, 'versions')), ['1.0.0'])
})

test('F: a lock left by an open that died is taken over', async () => {
  const w = world()
  const module = new URL('../src/runtime/open-lock.ts', import.meta.url).href
  const dead = spawn(process.execPath, ['--input-type=module', '-e', `
    const { oneAtATime } = await import(${JSON.stringify(module)})
    await oneAtATime(${JSON.stringify(w.support)}, async () => process.kill(process.pid, 'SIGKILL'))
  `])
  const signal = await new Promise(r => dead.on('exit', (_, s) => r(s)))
  assert.equal(signal, 'SIGKILL')
  assert.equal((await w.open()).kind, 'core')
})

test('A: a hub that starts answering during the first open leaves no claim behind', async () => {
  const w = world()
  let asked = 0
  assert.deepEqual(await w.open({ answers: async () => asked++ > 0 }), { kind: 'terminal' })
  assert.equal(existsSync(w.support), false)
  assert.equal(w.calls(), '')
})
