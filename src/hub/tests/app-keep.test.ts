import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appKept } from '../app-keep.ts'

function setup(o: { channel?: string; present?: boolean; away?: boolean; saves?: boolean } = {}) {
  const s = { channel: o.channel ?? 'app', present: o.present ?? true, away: o.away ?? false, now: 1_000_000, open: new Set<string>(), posted: [] as string[], saved: [] as string[] }
  const kept = appKept({
    channel: () => s.channel, present: () => s.present, away: () => s.away, now: () => s.now,
    save: text => { if (o.saves === false) return false; s.saved.push(text); return true },
    open: id => s.open.has(id), post: async text => { s.posted.push(text); return true },
  })
  return { s, kept }
}

test('the app holds only when app is the channel, a window is open and the owner is not away', () => {
  assert.equal(setup().kept.holds(), true)
  assert.equal(setup({ channel: 'slack' }).kept.holds(), false)
  assert.equal(setup({ present: false }).kept.holds(), false)
  assert.equal(setup({ away: true }).kept.holds(), false)
})

test('a card still open after 5 minutes goes to Slack once', async () => {
  const { s, kept } = setup()
  s.open.add('c1')
  let posts = 0
  kept.card('c1', async () => { posts++ })
  s.now += 4 * 60_000
  await kept.sweep()
  assert.equal(posts, 0)
  s.now += 61_000
  await kept.sweep()
  await kept.sweep()
  assert.equal(posts, 1)
})

test('a card answered before 5 minutes never goes to Slack', async () => {
  const { s, kept } = setup()
  s.open.add('c1')
  let posts = 0
  kept.card('c1', async () => { posts++ })
  s.open.delete('c1')
  s.now += 10 * 60_000
  await kept.sweep()
  assert.equal(posts, 0)
})

test('when the window closes, open cards go to Slack once and answered ones stay quiet', async () => {
  const { s, kept } = setup()
  s.open.add('c1')
  const sent: string[] = []
  kept.card('c1', async () => { sent.push('c1') })
  kept.card('c2', async () => { sent.push('c2') })
  s.present = false
  await kept.sweep()
  await kept.sweep()
  assert.deepEqual(sent, ['c1'])
})

test('when the owner goes away, open cards go to Slack', async () => {
  const { s, kept } = setup()
  s.open.add('c1')
  const sent: string[] = []
  kept.card('c1', async () => { sent.push('c1') })
  s.away = true
  await kept.sweep()
  assert.deepEqual(sent, ['c1'])
})

test('a note the app has not shown when the window closes goes to Slack once; a shown one does not', async () => {
  const { s, kept } = setup()
  assert.equal(kept.note('one'), true)
  kept.shown()
  assert.equal(kept.note('two'), true)
  s.present = false
  await kept.sweep()
  await kept.sweep()
  assert.deepEqual(s.posted, ['two'])
})

test('a note that fails to save is refused, so the caller can use Slack', () => {
  const { kept } = setup({ saves: false })
  assert.equal(kept.note('x'), false)
})
