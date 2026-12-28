import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_ATTACHMENTS, capAttachments, ignoreRepeat, once, refuseUnsendable, unlessBusy } from '../guard.ts'

function clock(start = 1000) {
  let t = start
  return { now: () => t, tick: (ms: number) => { t += ms } }
}

test('a fast double or triple click acts once', () => {
  const c = clock()
  let runs = 0
  const act = once(() => { runs++ }, { within: 280, now: c.now })
  act(); c.tick(40); act(); c.tick(40); act()
  assert.equal(runs, 1)
})

test('a click after the window acts again', () => {
  const c = clock()
  let runs = 0
  const act = once(() => { runs++ }, { within: 280, now: c.now })
  act(); c.tick(281); act()
  assert.equal(runs, 2)
})

test('an async action ignores clicks until it settles, even past the window', async () => {
  const c = clock()
  let runs = 0
  let release = () => {}
  const act = once(() => { runs++; return new Promise<void>(resolve => { release = resolve }) }, { within: 280, now: c.now })
  act(); c.tick(900); act()
  assert.equal(runs, 1)
  release()
  await Promise.resolve(); await Promise.resolve()
  c.tick(300); act()
  assert.equal(runs, 2)
})

test('an async action that rejects still frees the next click', async () => {
  const c = clock()
  let runs = 0
  const act = once(() => { runs++; return Promise.reject(new Error('no')) }, { within: 0, now: c.now })
  act()
  await new Promise(resolve => setTimeout(resolve, 0))
  c.tick(1); act()
  assert.equal(runs, 2)
})

test('a held Enter key acts once: repeat keydowns are cancelled, the first is not', () => {
  let cancelled = 0
  const press = ignoreRepeat((event: { repeat: boolean, preventDefault: () => void }) => { if (event.repeat) cancelled++ })
  const first = { repeat: false, preventDefault: () => { throw new Error('first press must go through') } }
  press(first)
  const held = { repeat: true, preventDefault: () => { cancelled++ } }
  press(held)
  assert.equal(cancelled, 1)
})

test('attachments stop at 20 per message and say how many fit', () => {
  const have = Array.from({ length: 18 }, (_, i) => `a${i}`)
  const next = ['b0', 'b1', 'b2', 'b3']
  assert.equal(MAX_ATTACHMENTS, 20)
  assert.deepEqual(capAttachments(have, next), { files: [...have, 'b0', 'b1'], dropped: 2, notice: 'Attached the first 2. A message holds up to 20 files.' })
  assert.deepEqual(capAttachments(have.concat(['x', 'y']), ['z']), { files: have.concat(['x', 'y']), dropped: 1, notice: 'A message holds up to 20 files.' })
  assert.deepEqual(capAttachments([], ['a']), { files: ['a'], dropped: 0, notice: undefined })
})

test('a file over the upload limit is refused before it uploads, and the rest are kept', () => {
  const most = 25 * 1024 * 1024
  const small = { name: 'notes.txt', size: 1200 }, huge = { name: 'screen-recording.mov', size: most + 1 }, edge = { name: 'edge.bin', size: most }
  assert.deepEqual(refuseUnsendable([small, huge, edge], most), { files: [small, edge], notice: 'screen-recording.mov is over the 25 MB limit, so it was not attached.' })
  assert.deepEqual(refuseUnsendable([huge, { name: 'b.mov', size: most + 5 }], most), { files: [], notice: '2 files are over the 25 MB limit, so they were not attached.' })
  assert.deepEqual(refuseUnsendable([small], most), { files: [small], notice: undefined })
})

test('an empty file is not attached, and the rest still are', () => {
  const note = { name: 'note.txt', size: 4 }, empty = { name: '.gitkeep', size: 0 }, most = 25 * 1024 * 1024
  assert.deepEqual(refuseUnsendable([note, empty], most), { files: [note], notice: '.gitkeep is empty, so it was not attached.' })
  assert.deepEqual(refuseUnsendable([empty, { ...empty, name: 'b' }, { name: 'c.mov', size: most + 1 }], most), { files: [], notice: 'c.mov is over the 25 MB limit, so it was not attached. 2 files are empty, so they were not attached.' })
})

test('a busy button ignores a click and does not submit its form', () => {
  let runs = 0, prevented = 0
  const event = { preventDefault: () => { prevented++ } }
  unlessBusy(true, () => { runs++ })!(event)
  assert.deepEqual([runs, prevented], [0, 1])
  unlessBusy(false, () => { runs++ })!(event)
  assert.deepEqual([runs, prevented], [1, 1])
})
