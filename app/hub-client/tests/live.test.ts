import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { openLive, troubleOf } from '../live.ts'

test('a streamed answer that carries an error is trouble, with its words, and a good answer is not', () => {
  assert.equal(troubleOf({ type: 'waiting', error: 'Kage is not running' }), 'Kage is not running')
  assert.equal(troubleOf({ type: 'jobs', error: 7 }), 'Kage could not answer')
  assert.equal(troubleOf({ type: 'waiting', rows: [] }), undefined)
  assert.equal(troubleOf(undefined), 'Kage could not answer')
})

class FakeSource extends EventTarget {
  static CLOSED = 2
  static all: FakeSource[] = []
  readyState = 1
  onerror: (() => void) | undefined
  constructor() { super(); FakeSource.all.push(this) }
  close() { this.readyState = FakeSource.CLOSED }
}

function fakeBrowser() {
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible', querySelector: () => null, querySelectorAll: () => [] })
  const window = new EventTarget()
  Object.assign(globalThis, { EventSource: FakeSource, document, window })
  FakeSource.all = []
  return { document, window }
}

const openStreams = () => FakeSource.all.filter(s => s.readyState !== FakeSource.CLOSED).length

test('returning to view replaces the stream, a hidden page does not, and closing stops it all', t => {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 })
  t.after(() => mock.timers.reset())
  const { document, window } = fakeBrowser()
  const troubles: string[] = []
  const close = openLive(() => {}, why => troubles.push(why))
  for (let i = 0; i < 6; i++) { mock.timers.tick(10_000); FakeSource.all.at(-1)!.dispatchEvent(new MessageEvent('beat', { data: '{}' })) }
  assert.equal(FakeSource.all.length, 1)
  document.visibilityState = 'hidden'
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(FakeSource.all.length, 1)
  document.visibilityState = 'visible'
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(FakeSource.all.length, 2)
  mock.timers.tick(6_000)
  window.dispatchEvent(new Event('online'))
  assert.equal(FakeSource.all.length, 3)
  assert.equal(openStreams(), 1)
  assert.deepEqual(troubles, [])
  close()
  mock.timers.tick(120_000)
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(FakeSource.all.length, 3)
  assert.equal(openStreams(), 0)
})

test('an open page reloads once when the bridge serves a newer build, also after the stream is replaced', () => {
  fakeBrowser()
  let reloads = 0
  Object.assign(globalThis, { location: { reload: () => { reloads++ } } })
  const beat = (build: string) => FakeSource.all.at(-1)!.dispatchEvent(new MessageEvent('beat', { data: JSON.stringify({ build }) }))
  const first = openLive(() => {}, () => {})
  beat('one')
  first()
  const again = openLive(() => {}, () => {})
  beat('two')
  beat('two')
  again()
  assert.equal(reloads, 1)
})
