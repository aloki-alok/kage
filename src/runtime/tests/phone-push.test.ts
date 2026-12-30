import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createECDH, randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { phonePush } from '../phone-push.ts'

const phoneKeys = () => ({ p256dh: createECDH('prime256v1').generateKeys('base64url'), auth: randomBytes(16).toString('base64url') })
const address = (name: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: phoneKeys() })

function setup(t: TestContext) {
  t.mock.method(console, 'error', () => {})
  const dir = mkdtempSync(join(tmpdir(), 'kage-push-')), sent: string[] = [], answers: Record<string, number> = {}
  const hub = { waiting: [] as object[], cards: [] as object[], threads: [] as object[], notifications: true, asked: 0 }
  const clock = { now: 0 }, listed = new Set(['p1', 'p2'])
  const make = () => phonePush({
    dir, now: () => clock.now, listed: id => listed.has(id),
    ask: async question => {
      hub.asked++
      return question === 'settings' ? { notifications: hub.notifications } : { rows: question === 'threads' ? hub.threads : question === 'waiting' ? hub.waiting : hub.cards }
    },
    post: async (endpoint, request) => {
      const name = endpoint.split('/').at(-1)!
      sent.push(name)
      assert.ok(request.body.length > 100)
      return answers[name] ?? 201
    },
  })
  const push = make()
  async function later(seconds: number) { clock.now += seconds * 1000; await push.look() }
  return { dir, hub, sent, answers, clock, listed, push, later, make }
}
const card = { id: 'c1', key: 'mac:1' }

test('a card that waits reaches every phone that asked for alerts, once', async t => {
  const s = setup(t)
  assert.equal(s.push.join('p1', address('one')), true)
  assert.equal(s.push.join('p2', address('two')), true)
  await s.later(0)
  s.hub.cards = [card]
  await s.later(10)
  await s.later(30)
  await s.later(30)
  assert.deepEqual(s.sent, ['one', 'two'])
})

test('Kage asks the hub nothing while no phone wants alerts', async t => {
  const s = setup(t)
  await s.later(10)
  assert.equal(s.hub.asked, 0)
})

test('a removed phone gets nothing, and an address its service ended is forgotten', async t => {
  const s = setup(t)
  s.push.join('p1', address('one'))
  s.push.join('p2', address('two'))
  await s.later(0)
  s.listed.delete('p1')
  s.answers['two'] = 410
  s.hub.cards = [card]
  await s.later(10)
  await s.later(30)
  s.hub.cards = [card, { id: 'c2', key: 'mac:1' }]
  await s.later(10)
  await s.later(30)
  assert.deepEqual(s.sent, ['two'])
})

test('an alert the service could not take is sent again, and given up after ten minutes', async t => {
  const s = setup(t)
  s.push.join('p1', address('one'))
  await s.later(0)
  s.hub.cards = [card]
  s.answers['one'] = 503
  await s.later(10)
  await s.later(30)
  await s.later(30)
  assert.equal(s.sent.length, 2)
  s.answers['one'] = 201
  await s.later(30)
  await s.later(30)
  assert.equal(s.sent.length, 3)
  s.answers['one'] = 503
  s.hub.cards = [card, { id: 'c2', key: 'mac:1' }]
  await s.later(10)
  await s.later(30)
  await s.later(700)
  const tries = s.sent.length
  await s.later(30)
  assert.equal(s.sent.length, tries)
})

test('with notifications off in Kage, no phone is told, and turning them on tells nothing old', async t => {
  const s = setup(t)
  s.push.join('p1', address('one'))
  await s.later(0)
  s.hub.notifications = false
  s.hub.cards = [card]
  await s.later(10)
  await s.later(30)
  s.hub.notifications = true
  await s.later(30)
  assert.deepEqual(s.sent, [])
})

test('only the services that wake phones are accepted as an address', t => {
  const s = setup(t), good = address('one')
  for (const endpoint of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com.evil.example/x', 'https://evil.example/fcm.googleapis.com', 'https://fcm.googleapis.com:8443/x', 'https://me@fcm.googleapis.com/x', 'nonsense'])
    assert.equal(s.push.join('p1', { ...good, endpoint }), false, endpoint)
  assert.equal(s.push.join('p1', { ...good, keys: { ...good.keys, p256dh: 'short' } }), false)
  for (const endpoint of ['https://web.push.apple.com/abc', 'https://updates.push.services.mozilla.com/wpush/v2/abc', 'https://wns2-by3p.notify.windows.com/w/?token=abc'])
    assert.equal(s.push.join('p1', { ...good, endpoint }), true, endpoint)
})

test('a restart keeps the phones and the key they were given, in a file only the owner can read', async t => {
  const s = setup(t), key = s.push.key()
  s.push.join('p1', address('one'))
  const again = s.make()
  assert.equal(again.key(), key)
  assert.equal(statSync(join(s.dir, 'phone-alerts.json')).mode & 0o777, 0o600)
  await again.look()
  s.hub.cards = [card]
  s.clock.now += 10_000
  await again.look()
  s.clock.now += 30_000
  await again.look()
  assert.deepEqual(s.sent, ['one'])
})

test('a hub that does not answer changes nothing, and the alert still goes out after it is back', async t => {
  const s = setup(t)
  s.push.join('p1', address('one'))
  await s.later(0)
  const cards = s.hub.cards
  Object.defineProperty(s.hub, 'cards', { get() { throw new Error('down') }, configurable: true })
  await s.later(30)
  Object.defineProperty(s.hub, 'cards', { value: [...cards, card], configurable: true })
  await s.later(10)
  await s.later(30)
  assert.deepEqual(s.sent, ['one'])
})

test('nothing is written until a phone asks', t => {
  const s = setup(t)
  assert.equal(existsSync(join(s.dir, 'phone-alerts.json')), false)
  s.push.key()
  assert.match(readFileSync(join(s.dir, 'phone-alerts.json'), 'utf8'), /publicKey/)
})
