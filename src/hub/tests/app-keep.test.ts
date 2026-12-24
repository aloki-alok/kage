import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appKept } from '../app-keep.ts'

function setup(o: { channel?: string; present?: boolean; away?: boolean; saves?: boolean; post?: (text: string) => Promise<boolean>; stored?: { at: number; text: string }[] } = {}) {
  const s = { stored: o.stored ?? [] as { at: number; text: string }[], channel: o.channel ?? 'app', present: o.present ?? true, away: o.away ?? false, now: 1_000_000, open: new Set<string>(), posted: [] as string[], saved: [] as string[] }
  const kept = appKept({
    channel: () => s.channel, present: () => s.present, away: () => s.away, now: () => s.now,
    save: text => { if (o.saves === false) return false; s.saved.push(text); return true },
    open: id => s.open.has(id), post: o.post ?? (async text => { s.posted.push(text); return true }), pending: { load: () => s.stored, save: list => { s.stored = list } },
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

test('a note with the window open is not posted, until it has gone unshown for 5 minutes', async () => {
  const { s, kept } = setup()
  kept.note('one')
  await kept.sweep()
  s.now += 4 * 60_000 + 59_000
  await kept.sweep()
  assert.deepEqual(s.posted, [])
  s.now += 1_000
  await kept.sweep()
  await kept.sweep()
  assert.deepEqual(s.posted, ['one'])
})

test('a card is held at 4:59 and posted at 5:00', async () => {
  const { s, kept } = setup()
  s.open.add('c1')
  let posts = 0
  kept.card('c1', async () => { posts++ })
  s.now += 299_000
  await kept.sweep()
  assert.equal(posts, 0)
  s.now += 1_000
  await kept.sweep()
  assert.equal(posts, 1)
})

test('a card whose Slack post fails is tried again on the next sweep, then not again', async () => {
  const { s, kept } = setup({ present: false })
  s.open.add('c1')
  let tries = 0
  kept.card('c1', async () => { if (++tries === 1) throw new Error('slack down') })
  await kept.sweep()
  await kept.sweep()
  await kept.sweep()
  assert.equal(tries, 2)
})

test('a note whose Slack post fails or returns false is tried again on the next sweep', async () => {
  let tries = 0
  const { s, kept } = setup({ present: false, post: async () => { tries++; if (tries === 1) throw new Error('down'); return tries > 2 } })
  kept.note('x')
  await kept.sweep()
  await kept.sweep()
  await kept.sweep()
  await kept.sweep()
  assert.equal(tries, 3)
  assert.deepEqual(s.stored, [])
})

test('kept notes are capped at 200, the oldest dropping first', () => {
  const { s, kept } = setup()
  for (let i = 0; i < 205; i++) kept.note(`n${i}`)
  assert.equal(s.stored.length, 200)
  assert.equal(s.stored[0]!.text, 'n5')
})

test('after a restart, an unshown note and an open card kept before it still reach Slack once the window closes', async () => {
  const { s, kept } = setup({ present: false, stored: [{ at: 1, text: 'old note' }] })
  let posts = 0
  kept.restore([{ id: 'c1', post: async () => { posts++ } }])
  s.open.add('c1')
  await kept.sweep()
  await kept.sweep()
  assert.equal(posts, 1)
  assert.deepEqual(s.posted, ['old note'])
})
