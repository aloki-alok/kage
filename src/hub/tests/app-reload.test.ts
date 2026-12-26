import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appReload } from '../app-reload.ts'
import type { Told } from '../../runtime/app-control.ts'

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
