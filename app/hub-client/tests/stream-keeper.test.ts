import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keepStream, type StreamEvents } from '../stream-keeper.ts'

function page() {
  let at = 1_000_000, silences = 0
  const streams: { on: StreamEvents; open: boolean; at: number }[] = []
  const keeper = keepStream({
    now: () => at,
    connect: on => {
      const made = { on, open: true, at }
      streams.push(made)
      return { close: () => { made.open = false } }
    },
    silent: () => { silences++ },
  })
  const pass = (seconds: number, each?: () => void) => { for (let i = 0; i < seconds; i++) { at += 1_000; each?.(); keeper.tick() } }
  const sleep = (seconds: number) => { at += seconds * 1_000 }
  const latest = () => streams.at(-1)!
  const openNow = () => streams.filter(s => s.open).length
  return { keeper, streams, pass, sleep, latest, openNow, silences: () => silences }
}

test('a stream that beats is left alone', () => {
  const p = page()
  p.pass(120, () => p.latest().on.heard())
  assert.equal(p.streams.length, 1)
  assert.equal(p.silences(), 0)
})

test('a stream that goes silent is replaced, and the page is told once', () => {
  const p = page()
  p.pass(24)
  assert.equal(p.streams.length, 1)
  p.pass(3)
  assert.equal(p.streams.length, 2)
  assert.equal(p.openNow(), 1)
  assert.equal(p.silences(), 1)
})

test('a server that never answers is tried less and less often, but at least twice a minute', () => {
  const p = page()
  const tried: number[] = []
  p.pass(600, () => { if (p.latest().open) { tried.push(p.latest().at); p.latest().on.closed() } })
  const gaps = [...new Set(tried)].slice(1).map((at, i, all) => (at - (i ? all[i - 1]! : 1_000_000)) / 1_000)
  assert.deepEqual(gaps.slice(0, 7), [2, 3, 5, 9, 17, 31, 31])
  assert.ok(p.streams.length < 30, `${p.streams.length} streams in ten minutes`)
})

test('hearing the server again makes the next retry prompt', () => {
  const p = page()
  p.pass(120, () => { if (p.latest().open) p.latest().on.closed() })
  p.pass(40, () => { if (p.latest().open) p.latest().on.heard() })
  const before = p.streams.length
  p.latest().on.closed()
  p.pass(2)
  assert.equal(p.streams.length, before + 1)
})

test('coming back to the page opens a fresh stream at once, one at a time', () => {
  const p = page()
  p.sleep(3_600)
  p.keeper.wake()
  assert.equal(p.streams.length, 2)
  p.keeper.wake()
  p.keeper.wake()
  assert.equal(p.streams.length, 2)
  assert.equal(p.openNow(), 1)
})

test('a replaced stream that speaks late changes nothing', () => {
  const p = page()
  const old = p.latest()
  p.sleep(3_600)
  p.keeper.wake()
  old.on.closed()
  assert.equal(p.openNow(), 1)
  p.pass(26, () => old.on.heard())
  assert.equal(p.silences(), 1)
})

test('a stopped keeper opens nothing more', () => {
  const p = page()
  p.keeper.stop()
  p.sleep(3_600)
  p.keeper.wake()
  p.pass(60)
  assert.equal(p.streams.length, 1)
  assert.equal(p.openNow(), 0)
})
