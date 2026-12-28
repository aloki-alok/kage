import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { appDeliveries, GithubRefused, type Delivered } from '../github-app.ts'
import { missedEvents } from '../github-missed.ts'
import { openStore } from '../../runtime/store.ts'

const NOW = Date.parse('2026-12-24T10:00:00Z'), MIN = 60_000
const sent = (id: number, minutesAgo: number, over: Partial<Delivered> = {}): Delivered => ({ id: String(id), guid: `g${id}`, event: 'check_suite', status_code: 500, delivered_at: new Date(NOW - minutesAgo * MIN).toISOString(), ...over })
function setup(list: Delivered[], lastLook: number | undefined = NOW - 10 * MIN) {
  const store = openStore(':memory:'), ran: string[] = [], read: string[] = [], asked: number[] = []
  if (lastLook !== undefined) store.save('github-heard-until', lastLook)
  const state = { down: false, back: false }
  const missed = missedEvents({
    saved: store, inbox: { take: (s, c, p) => store.take(s, c, p, NOW), handled: s => store.handled(s), failed: () => {}, has: s => store.has(s) }, now: () => NOW,
    deliveries: {
      since: async t => { asked.push(t); return list.filter(d => Date.parse(d.delivered_at) >= t) },
      payload: async id => { if (state.down) throw new Error('fetch failed'); read.push(id); return { id } },
    },
    run: async (type, body, source) => { if (state.back) { store.untake(source); throw new Error('not now') } ran.push(`${type} ${body} ${source}`); return true },
  })
  return { store, ran, read, asked, state, missed }
}

test('an event GitHub could not deliver is read from GitHub and run once, oldest first', async () => {
  const t = setup([sent(3, 1), sent(2, 2, { status_code: 202 }), sent(1, 3)])
  t.store.take('github:g3', 'github', null, NOW)
  await t.missed.look()
  await t.missed.look()
  assert.deepEqual(t.ran, ['check_suite {"id":"1"} github:g1'])
  const both = setup([sent(5, 1), sent(4, 2)])
  await both.missed.look()
  assert.deepEqual(both.read, ['4', '5'])
})
test('the first look runs nothing old, and a long sleep is made up for at most a day back', async () => {
  const first = setup([sent(1, 3)], undefined)
  first.store.save('github-heard-until', undefined)
  await first.missed.look()
  assert.deepEqual([first.ran, first.asked, first.store.load('github-heard-until')], [[], [], NOW])
  const slept = setup([], NOW - 5 * 24 * 60 * MIN)
  await slept.missed.look()
  assert.ok(slept.asked[0]! >= NOW - 24 * 60 * MIN - 10 * MIN)
})
test('a look that fails part way is tried again from the same time', async () => {
  const t = setup([sent(1, 3)])
  t.state.down = true
  await t.missed.look()
  assert.deepEqual([t.ran, t.store.load('github-heard-until')], [[], NOW - 10 * MIN])
  t.state.down = false
  await t.missed.look()
  assert.deepEqual([t.ran.length, t.store.load('github-heard-until')], [1, NOW])
})
test('an event GitHub no longer has is skipped, and one it cannot give now is tried until it can', async () => {
  const t = setup([])
  const ran: string[] = [], read: string[] = [], state = { status: 503 }
  let relists = 0
  const list = [sent(3, 1), sent(2, 2), sent(1, 3), sent(4, 4, { event: 'installation' })]
  const missed = missedEvents({ saved: t.store, inbox: { take: (s, c, p) => t.store.take(s, c, p, NOW), handled: s => t.store.handled(s), failed: () => {}, has: s => t.store.has(s) }, now: () => NOW, relist: () => { relists++ },
    deliveries: { since: async () => list, payload: async id => { read.push(id); if (id === '1') throw new GithubRefused(404, 'gone'); if (id === '2' && state.status) throw new GithubRefused(state.status, 'later'); return { id } } },
    run: async (_t, _b, source) => { ran.push(source); return true } })
  for (let i = 0; i < 12; i++) await missed.look()
  assert.deepEqual([ran, read.filter(x => x === '1').length, t.store.load('github-heard-until')], [['github:g3'], 1, NOW - 10 * MIN])
  state.status = 0
  await missed.look()
  assert.deepEqual([ran, t.store.load('github-heard-until')], [['github:g3', 'github:g2'], NOW])
  assert.equal(relists, 1)
})
test('an event given back while it ran is looked for again from the same time', async () => {
  const t = setup([sent(1, 3)])
  t.state.back = true
  await t.missed.look()
  assert.equal(t.store.load('github-heard-until'), NOW - 10 * MIN)
  t.state.back = false
  await t.missed.look()
  assert.deepEqual([t.ran.length, t.store.load('github-heard-until')], [1, NOW])
})
test('one event that fails to run does not hold back the ones after it', async () => {
  const t = setup([sent(2, 1), sent(1, 2)])
  const ran: string[] = []
  const missed = missedEvents({ saved: t.store, inbox: { take: (s, c, p) => t.store.take(s, c, p, NOW), handled: s => t.store.handled(s), failed: () => {}, has: s => t.store.has(s) }, now: () => NOW,
    deliveries: { since: async () => [sent(2, 1), sent(1, 2)], payload: async id => ({ id }) },
    run: async (_t, _b, source) => { ran.push(source); if (source === 'github:g1') throw new Error('bad event'); return true } })
  await missed.look()
  assert.deepEqual(ran, ['github:g1', 'github:g2'])
  assert.equal(t.store.load('github-heard-until'), NOW)
})
test("the app's delivery list is read page by page, only as far back as asked", async () => {
  const key = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs1', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } }).privateKey
  const asked: string[] = []
  const page = (n: number) => [sent(n * 10 + 1, n * 5), sent(n * 10 + 2, n * 5 + 1)]
  const fetchFn = (async (url: string) => {
    asked.push(url)
    const n = Number(/cursor=(\d)/.exec(url)?.[1] ?? 0)
    return url.endsWith('/7') ? Response.json({ request: { payload: { action: 'completed' } } }) : Response.json(page(n), { headers: { link: `<https://api.github.com/app/hook/deliveries?cursor=${n + 1}>; rel="next"` } })
  }) as typeof fetch
  const d = appDeliveries({ id: 1, key }, fetchFn)
  assert.deepEqual((await d.since(NOW - 5 * MIN)).map(x => x.id), ['1', '2', '11'])
  assert.equal(asked.length, 2)
  assert.deepEqual(await d.payload('7'), { action: 'completed' })
})
test('a delivery id longer than a number can hold is kept digit for digit', async () => {
  const key = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs1', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } }).privateKey
  const body = `[{"id":218549036722241537,"guid":"g","event":"status","status_code":500,"delivered_at":"${new Date(NOW).toISOString()}"}]`
  const d = appDeliveries({ id: 1, key }, (async () => new Response(body)) as typeof fetch)
  assert.equal((await d.since(NOW - MIN))[0]!.id, '218549036722241537')
})
