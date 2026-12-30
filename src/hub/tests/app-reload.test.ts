import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appReload, pageRebuild, rebuildPage, reloadApp } from '../app-reload.ts'
import { codeOf } from '../../runtime/app-build.ts'
import { holdControl, type Told } from '../../runtime/app-control.ts'
import { appToken } from '../../runtime/owner-key.ts'

function world(told: Told | 'silent' | undefined, o: { onDisk?: string; works?: boolean } = {}) {
  const w = { told, onDisk: 'new', works: true, started: 0, ...o }
  const job = appReload({ hub: 'new', onDisk: () => w.onDisk, app: async () => w.told, start: async () => { w.started++; if (w.works) w.told = { code: 'new', port: 1, talking: false } } })
  return Object.assign(w, { look: async (times = 1) => { for (let i = 0; i < times; i++) await job.run(0) } })
}

test('after an update, an app that still runs the old code is started again, once', async () => {
  const w = world({ code: 'old', port: 1, talking: false })
  await w.look(5)
  assert.equal(w.started, 1)
})

test('a call is never cut: the app waits until it is over', async () => {
  const w = world({ code: 'old', port: 1, talking: true })
  await w.look(3)
  assert.equal(w.started, 0)
  w.told = { code: 'old', port: 1, talking: false }
  await w.look()
  assert.equal(w.started, 1)
})

test('an app that is closed, does not answer, refuses, or cannot say if a call is on is left alone', async () => {
  for (const told of [undefined, 'silent', { refused: true, talking: false }, { code: 'old', port: 1 }, { code: 'old', talking: false }] as const) {
    const w = world(told)
    await w.look(2)
    assert.equal(w.started, 0, JSON.stringify(told))
  }
})

test('while newer code waits for Kage itself to restart, the app waits too', async () => {
  const w = world({ code: 'old', port: 1, talking: false }, { onDisk: 'newer' })
  await w.look(3)
  assert.equal(w.started, 0)
})

test('an app that will not start on the new code is tried a few times, then left alone', async () => {
  const w = world({ code: 'old', port: 1, talking: false }, { works: false })
  await w.look(20)
  assert.equal(w.started, 5)
})

test('the hub asks for a reload, never for an open, so an app closed meanwhile stays closed', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-reload-hub-')), ran = join(dir, 'ran'), key = 'c3'.repeat(32)
  mkdirSync(join(dir, 'src/cli'), { recursive: true })
  writeFileSync(join(dir, 'src/cli/app.ts'), `import { writeFileSync } from 'node:fs'\nwriteFileSync(${JSON.stringify(ran)}, process.argv[2])\n`)
  const app = await holdControl(dir, appToken(key), async () => ({ code: 'old', port: 1, talking: false }))
  t.after(() => { app?.close() })
  await reloadApp(dir, dir, key).run(0)
  assert.equal(readFileSync(ran, 'utf8'), 'reload')
})

function page(o: { told?: Told | 'silent'; settled?: boolean; works?: boolean } = {}) {
  const w = { told: { code: 'new', port: 1, talking: false } as Told | 'silent' | undefined, settled: true, works: true, source: 'two', built: 'one', builds: 0, ...o }
  const job = pageRebuild({ settled: () => w.settled, onDisk: () => 'new', app: async () => w.told, unbuilt: () => w.source === w.built ? undefined : w.source, build: async () => { w.builds++; if (w.works) w.built = w.source } })
  return Object.assign(w, { look: async (times = 1) => { for (let i = 0; i < times; i++) await job.run(0) } })
}

test('an update that only changes the screens rebuilds them, once for each update', async () => {
  const w = page()
  await w.look(3)
  assert.equal(w.builds, 1)
  w.source = 'three'
  await w.look(3)
  assert.equal(w.builds, 2)
})

test('the screens are not rebuilt in a call, for a closed app, or before Kage and the app run the new code', async () => {
  for (const o of [{ told: { code: 'new', port: 1, talking: true } }, { told: { code: 'new', port: 1 } }, { told: undefined }, { told: 'silent' as const }, { told: { refused: true as const } }, { told: { code: 'old', port: 1, talking: false } }, { settled: false }]) {
    const w = page(o)
    await w.look(2)
    assert.equal(w.builds, 0, JSON.stringify(o))
  }
})

test('screens that will not build are tried a few times, then again after the next update', async () => {
  const w = page({ works: false })
  await w.look(20)
  assert.equal(w.builds, 5)
  Object.assign(w, { source: 'three', works: true })
  await w.look(3)
  assert.equal(w.builds, 6)
})

async function updatedOnDisk(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-page-hub-')), ran = join(dir, 'ran'), key = 'c3'.repeat(32), entry = join(dir, 'src/cli/app.ts')
  mkdirSync(join(dir, 'src/cli'), { recursive: true })
  mkdirSync(join(dir, 'app'))
  writeFileSync(join(dir, 'app/package.json'), '{}')
  writeFileSync(entry, `import { writeFileSync } from 'node:fs'\nwriteFileSync(${JSON.stringify(ran)}, process.argv[2])\n`)
  const app = await holdControl(dir, appToken(key), async () => ({ code: codeOf(entry), port: 1, talking: false }))
  t.after(() => { app?.close() })
  return { dir, ran, job: rebuildPage(dir, dir, key) }
}

test('the hub sees changed screens on disk and only builds them, so the app keeps running', async t => {
  const { ran, job } = await updatedOnDisk(t)
  await job.run(0)
  assert.equal(readFileSync(ran, 'utf8'), 'build')
})

test('an update that also changed the hub builds no screens until the hub restarts', async t => {
  const { dir, ran, job } = await updatedOnDisk(t)
  writeFileSync(join(dir, 'hub.ts'), '')
  await job.run(0)
  assert.equal(existsSync(ran), false)
})
