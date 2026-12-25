import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lowDiskClock } from '../low-disk-clock.ts'
import { diskLine } from '../../core/low-disk.ts'
import { openStore } from '../store.ts'

const GB = 1e9

function hub(store = openStore(':memory:')) {
  const dms: string[] = []
  let free: number | undefined = 50 * GB, slackUp = true
  const job = lowDiskClock({ free: async () => free, state: store, notify: async t => { if (slackUp) dms.push(t); return slackUp } })
  return { store, dms, job, check: () => job.run(0), set: (gb?: number) => { free = gb === undefined ? undefined : gb * GB }, slack: (up: boolean) => { slackUp = up } }
}

test('low free space is said once, naming what is left', async () => {
  const h = hub()
  await h.check()
  h.set(7.4); await h.check(); await h.check()
  h.set(3); await h.check()
  assert.equal(h.dms.length, 1)
  assert.match(h.dms[0]!, /7 GB free/)
})

test('it is said again only after free space has clearly recovered', async () => {
  const h = hub()
  h.set(9); await h.check()
  h.set(11); await h.check()
  h.set(9); await h.check()
  assert.equal(h.dms.length, 1)
  h.set(30); await h.check()
  h.set(9); await h.check()
  assert.equal(h.dms.length, 2)
})

test('a restart while space is still low says nothing again', async () => {
  const first = hub()
  first.set(4); await first.check()
  const second = hub(first.store)
  second.set(4); await second.check()
  assert.deepEqual(second.dms, [])
})

test('a notice that could not be sent is sent on the next look', async () => {
  const h = hub()
  h.slack(false); h.set(4); await h.check()
  h.slack(true); await h.check()
  assert.equal(h.dms.length, 1)
})

test('a disk that cannot be read changes nothing', async () => {
  const h = hub()
  h.set(4); await h.check()
  h.set(undefined); await h.check()
  h.set(4); await h.check()
  assert.equal(h.dms.length, 1)
})

test('the doctor notes low space without failing the check, and is ok with enough', () => {
  assert.equal(diskLine(4 * GB).kind, 'note')
  assert.match(diskLine(4 * GB).text, /4 GB free/)
  assert.equal(diskLine(40 * GB).kind, 'ok')
})
