import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ownScrolls } from '../own-scroll.ts'

const frames = (s: ReturnType<typeof ownScrolls>, from: number, count: number, gap = 16) => Array.from({ length: count }, (_, i) => s.scrolled(from + i * gap))

test('a finger drag and the momentum after it are the person\'s own scroll', () => {
  const s = ownScrolls()
  s.touch(100, 500)
  s.drag(100, 470, 1000)
  assert.equal(s.scrolled(1010), true)
  s.lift(1100)
  assert.deepEqual([...new Set(frames(s, 1116, 60))], [true])
  assert.equal(s.last(), 1116 + 59 * 16)
})

test('a tap is not a drag, so a scroll after it is not theirs', () => {
  const s = ownScrolls()
  s.touch(100, 500)
  s.drag(102, 501, 1000)
  s.lift(1010)
  assert.equal(s.scrolled(1020), false)
})

test('a wheel, a trackpad, a scroll key and a held scrollbar are theirs', () => {
  const wheel = ownScrolls()
  wheel.wheelOrKey(1000)
  assert.equal(wheel.scrolled(1016), true)
  assert.equal(wheel.scrolled(1090), true)
  assert.equal(wheel.scrolled(1400), false)
  const bar = ownScrolls()
  bar.hold(true)
  assert.equal(bar.scrolled(5000), true)
  bar.hold(false)
  assert.equal(bar.scrolled(5300), false)
})

test('a scroll nobody asked for is not theirs, and it does not start a chain', () => {
  const s = ownScrolls()
  assert.deepEqual([...new Set(frames(s, 1000, 20))], [false])
  assert.equal(s.last(), -Infinity)
})

test('focus, the keyboard, a new touch or new content end their scroll', () => {
  const ends: [string, (s: ReturnType<typeof ownScrolls>) => void][] = [['interrupt', s => s.interrupt()], ['touch', s => s.touch(0, 0)], ['content', s => s.contentChanged(1020)]]
  for (const [name, end] of ends) {
    const s = ownScrolls()
    s.wheelOrKey(1000)
    s.scrolled(1016)
    end(s)
    assert.equal(s.scrolled(1032), false, name)
  }
})

test('a scroll right after new content is not theirs even while the wheel still turns', () => {
  const s = ownScrolls()
  s.contentChanged(1000)
  s.wheelOrKey(1010)
  assert.equal(s.scrolled(1020), false)
  s.wheelOrKey(1200)
  assert.equal(s.scrolled(1210), true)
})
