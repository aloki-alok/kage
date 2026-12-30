import { test } from 'node:test'
import assert from 'node:assert/strict'
import { progressLines } from '../progress.ts'

const MIN = 60_000
function setup(o: { on?: boolean; background?: boolean } = {}) {
  const edits: string[] = [], clock = { now: 0 }
  const p = progressLines({ on: () => o.on ?? true, now: () => clock.now, edit: async (_c, _ts, text) => void edits.push(text), background: () => o.background ?? false })
  const at = async (min: number) => { clock.now = min * MIN; await p.tick() }
  return { p, edits, at }
}

test('work that ends fast never touches its first line', async () => {
  const s = setup()
  s.p.acked('D1:1.1', 'D1', '2.2', 'On it: find the bug.')
  s.p.tool('D1:1.1', 'Read')
  await s.at(1)
  await s.p.ended('D1:1.1')
  assert.deepEqual(s.edits, [])
})

test('long work says in its first line how long it has run and what it does now', async () => {
  const s = setup()
  s.p.acked('D1:1.1', 'D1', '2.2', 'On it: find the bug.')
  s.p.tool('D1:1.1', 'mcp__stats__query')
  await s.at(4)
  assert.deepEqual(s.edits, ['On it: find the bug.\n_4 min in. Now: using stats._'])
})

test('it edits at most every three minutes', async () => {
  const s = setup()
  s.p.acked('D1:1.1', 'D1', '2.2', 'On it.')
  for (let m = 1; m <= 10; m++) await s.at(m)
  assert.equal(s.edits.length, 3)
})

test('when the run ends the line goes back to what it said, or says that background work goes on', async () => {
  const s = setup()
  s.p.acked('D1:1.1', 'D1', '2.2', 'On it.')
  await s.at(4)
  await s.p.ended('D1:1.1')
  await s.at(20)
  assert.deepEqual(s.edits.slice(1), ['On it.'])
  const b = setup({ background: true })
  b.p.acked('D1:1.1', 'D1', '2.2', 'On it.')
  await b.at(4)
  await b.p.ended('D1:1.1')
  assert.match(b.edits.at(-1)!, /background/)
})

test('with the setting on all, nothing is edited', async () => {
  const s = setup({ on: false })
  s.p.acked('D1:1.1', 'D1', '2.2', 'On it.')
  await s.at(9)
  assert.deepEqual(s.edits, [])
})

test('a line the session changed itself is never written over', async () => {
  const s = setup()
  s.p.acked('D1:1.1', 'D1', '2.2', 'On it.')
  await s.at(4)
  s.p.changed('D1', '2.2')
  await s.at(9)
  await s.p.ended('D1:1.1')
  assert.equal(s.edits.length, 1)
})
