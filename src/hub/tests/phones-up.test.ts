import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { phonesUp, startForPhones } from '../phones-up.ts'

function world(o: { wanted?: boolean; up?: boolean; startWorks?: boolean; closed?: boolean } = {}) {
  const w = { wanted: true, up: false, startWorks: true, closed: false, started: 0, told: 0, ...o }
  const job = phonesUp({ closed: () => w.closed, gaveUp: () => { w.told++ }, wanted: () => w.wanted, answers: async () => w.up, start: async () => { w.started++; w.up = w.startWorks } })
  return Object.assign(w, { look: async (times = 1) => { for (let i = 0; i < times; i++) await job.run(0) } })
}

test('after a restart with phones on, the server a phone talks to comes up by itself, once', async () => {
  const w = world()
  await w.look(3)
  assert.deepEqual([w.started, w.up], [1, true])
})

test('it stays closed when phones are off, and when the person closes it later', async () => {
  const off = world({ wanted: false })
  await off.look()
  off.wanted = true
  await off.look(3)
  assert.equal(off.started, 0)
  const open = world({ up: true })
  await open.look()
  open.up = false
  open.closed = true
  await open.look(3)
  assert.equal(open.started, 0)
  const early = world()
  await early.look()
  early.up = false
  early.closed = true
  await early.look(3)
  assert.equal(early.started, 1)
})

test('an app that stops by itself comes back, so a phone away from home is not locked out', async () => {
  const w = world({ up: true })
  await w.look()
  for (const n of [1, 2]) {
    w.up = false
    await w.look(3)
    assert.deepEqual([w.started, w.up], [n, true])
  }
})

test('an app that is slow to answer once is left running, so a call on it is not cut', async () => {
  const w = world({ up: true })
  await w.look()
  for (let i = 0; i < 3; i++) {
    w.up = false
    await w.look()
    w.up = true
    await w.look()
  }
  assert.equal(w.started, 0)
})

test('an app that was just brought back is also given a second look before the next restart', async () => {
  const w = world({ up: true })
  await w.look()
  w.up = false
  await w.look(2)
  assert.deepEqual([w.started, w.up], [1, true])
  w.up = false
  await w.look()
  assert.equal(w.started, 1)
})

test('a start that fails is tried a few times, then left alone, and the owner hears it once', async () => {
  const w = world({ startWorks: false })
  await w.look(20)
  assert.deepEqual([w.started, w.told], [5, 1])
})

test('an app that starts and dies again every time is told to the owner once, after the last try', async () => {
  const w = world({ up: true })
  await w.look()
  const die = async () => { w.up = false; await w.look(2) }
  for (let i = 0; i < 5; i++) await die()
  assert.deepEqual([w.started, w.told], [5, 0])
  w.up = false
  await w.look()
  assert.equal(w.told, 0)
  await w.look(10)
  assert.deepEqual([w.started, w.told], [5, 1])
})

test('when the last try fails after earlier ones worked, the owner still hears it once', async () => {
  const w = world({ up: true })
  await w.look()
  for (let i = 0; i < 4; i++) { w.up = false; await w.look(2) }
  w.startWorks = false
  w.up = false
  await w.look(20)
  assert.deepEqual([w.started, w.told], [5, 1])
})

test('after the last try, an app the owner closed, a slow answer or phones turned off tell the owner nothing', async () => {
  const spent = async () => {
    const w = world({ up: true })
    await w.look()
    for (let i = 0; i < 5; i++) { w.up = false; await w.look(2) }
    return w
  }
  const closed = await spent()
  closed.up = false
  closed.closed = true
  await closed.look(5)
  const slow = await spent()
  slow.up = false
  await slow.look()
  slow.up = true
  await slow.look(5)
  const off = await spent()
  off.wanted = false
  await off.look()
  off.wanted = true
  off.up = false
  await off.look(5)
  assert.deepEqual([closed.told, slow.told, off.told], [0, 0, 0])
})

test('the real job tells the owner in plain words once every start has failed', async () => {
  const root = mkdtempSync(join(tmpdir(), 'kage-up-')), dir = join(root, 'conf'), told: string[] = []
  mkdirSync(dir); mkdirSync(join(root, 'src/cli'), { recursive: true })
  writeFileSync(join(root, 'src/cli/app.ts'), 'process.exit(1)')
  writeFileSync(join(dir, 'phones.on'), '{"wanted":true}')
  const job = startForPhones(dir, root, 'k', text => { told.push(text) })
  for (let i = 0; i < 7; i++) await job.run(0)
  assert.equal(told.length, 1)
  assert.match(told[0]!, /Open Kage on the computer/)
})

test('the real job runs the app command only while phones are on, and says why a start failed without its output link', async t => {
  const said: string[] = []
  t.mock.method(process.stderr, 'write', (text: string) => { said.push(String(text)); return true })
  t.mock.method(console, 'error', (...a: unknown[]) => { said.push(a.join(' ')) })
  t.mock.method(console, 'log', (...a: unknown[]) => { said.push(a.join(' ')) })
  const root = mkdtempSync(join(tmpdir(), 'kage-up-')), dir = join(root, 'conf'), ran = join(root, 'ran')
  mkdirSync(dir); mkdirSync(join(root, 'src/cli'), { recursive: true })
  writeFileSync(join(root, 'src/cli/app.ts'), `import { appendFileSync } from 'node:fs'\nappendFileSync(${JSON.stringify(ran)}, process.argv[2] + ' ')\nconsole.log('http://private-link')\nconsole.error('first line')\nconsole.error('The app page is missing.')\nprocess.exit(1)\n`)
  await startForPhones(dir, root, 'k', () => {}).run(0)
  assert.equal(existsSync(ran), false)
  writeFileSync(join(dir, 'phones.on'), '{"wanted":true}')
  await startForPhones(dir, root, 'k', () => {}).run(0)
  assert.equal(readFileSync(ran, 'utf8'), 'url ')
  assert.match(said.join('\n'), /did not start for phones: The app page is missing\./)
  assert.doesNotMatch(said.join('\n'), /private-link/)
})
