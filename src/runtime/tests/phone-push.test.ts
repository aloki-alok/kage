import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createECDH, randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { phonePush } from '../phone-push.ts'

const phoneKeys = () => ({ p256dh: createECDH('prime256v1').generateKeys('base64url'), auth: randomBytes(16).toString('base64url') })
const address = (name: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: phoneKeys() })

function setup(t: TestContext) {
  t.mock.method(console, 'error', () => {})
  const dir = mkdtempSync(join(tmpdir(), 'kage-push-')), sent: string[] = [], urgent: string[] = [], answers: Record<string, number> = {}
  const hub = { waiting: [] as object[], cards: [] as object[], threads: [] as object[], notifications: true, asked: 0 }
  const clock = { now: 0 }, listed = new Set(['p1', 'p2'])
  const sizes: number[] = []
  const make = () => phonePush({
    dir, now: () => clock.now, listed: id => listed.has(id),
    ask: async question => {
      hub.asked++
      return question === 'settings' ? { notifications: hub.notifications } : { rows: question === 'threads' ? hub.threads : question === 'waiting' ? hub.waiting : hub.cards }
    },
    post: async (endpoint, request) => {
      const name = endpoint.split('/').at(-1)!
      sizes.push(request.body.length)
      sent.push(name)
      assert.ok(request.body.length > 100)
      urgent.push(request.headers.urgency)
      return answers[name] ?? 201
    },
  })
  const push = make()
  async function later(seconds: number) { clock.now += seconds * 1000; await push.look() }
  return { dir, hub, sizes, sent, urgent, answers, clock, listed, push, later, make }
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

test('a list Kage may not read right now is left alone, and works again after', async t => {
  const s = setup(t), file = join(s.dir, 'phone-alerts.json')
  s.push.join('p1', address('one'))
  const before = readFileSync(file, 'utf8')
  chmodSync(file, 0)
  const again = s.make()
  assert.throws(() => again.key())
  chmodSync(file, 0o600)
  assert.equal(readFileSync(file, 'utf8'), before)
  assert.equal(again.key(), s.push.key())
})

test('a damaged list, or one from a newer Kage, is set aside and phones can join again', t => {
  const s = setup(t), file = join(s.dir, 'phone-alerts.json')
  for (const text of ['{"version":1,', JSON.stringify({ version: 2, keys: {}, phones: {} })]) {
    writeFileSync(file, text, { mode: 0o600 })
    assert.equal(s.make().join('p1', address('one')), true)
    assert.equal(readFileSync(`${file}.unread`, 'utf8'), text)
  }
})

test('an alert waits when Kage cannot say if notifications are on', async t => {
  const s = setup(t)
  s.push.join('p1', address('one'))
  await s.later(0)
  s.hub.cards = [card]
  await s.later(10)
  const on = Object.getOwnPropertyDescriptor(s.hub, 'notifications')!
  Object.defineProperty(s.hub, 'notifications', { get() { throw new Error('down') }, configurable: true })
  await s.later(30)
  Object.defineProperty(s.hub, 'notifications', on)
  assert.deepEqual(s.sent, [])
  await s.later(10)
  assert.deepEqual(s.sent, ['one'])
})

test('a refused alert is not sent again, and a busy service is asked less and less often', async t => {
  const s = setup(t)
  s.push.join('p1', address('one'))
  await s.later(0)
  s.hub.cards = [card]
  s.answers['one'] = 403
  await s.later(10)
  for (let i = 0; i < 20; i++) await s.later(30)
  assert.equal(s.sent.length, 1)
  s.sent.length = 0
  s.answers['one'] = 429
  s.hub.cards = [card, { id: 'c2', key: 'mac:1' }]
  await s.later(10)
  for (let i = 0; i < 60; i++) await s.later(10)
  assert.ok(s.sent.length >= 3 && s.sent.length <= 7, String(s.sent.length))
})

test('an alert that could not go out is dropped once its card is answered', async t => {
  const s = setup(t)
  s.push.join('p1', address('one'))
  await s.later(0)
  s.hub.cards = [card]
  s.answers['one'] = 503
  await s.later(10)
  await s.later(30)
  assert.equal(s.sent.length, 1)
  s.hub.cards = []
  s.answers['one'] = 201
  await s.later(60)
  assert.equal(s.sent.length, 1)
})

test('a phone removed while its alert waits to go out again gets nothing', async t => {
  const s = setup(t)
  s.push.join('p1', address('one'))
  s.push.join('p2', address('two'))
  await s.later(0)
  s.hub.cards = [card]
  s.answers['one'] = 503
  await s.later(10)
  await s.later(30)
  s.listed.delete('p1')
  await s.later(60)
  assert.deepEqual(s.sent, ['one', 'two'])
})

test('a key that no phone could have made is refused', t => {
  const s = setup(t), offTheCurve = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url')
  assert.equal(s.push.join('p1', { ...address('one'), keys: { ...phoneKeys(), p256dh: offTheCurve } }), false)
})

test('two looks at the same time send an alert once', async t => {
  const s = setup(t)
  s.push.join('p1', address('one'))
  await s.later(0)
  s.hub.cards = [card]
  await s.later(10)
  s.clock.now += 30_000
  await Promise.all([s.push.look(), s.push.look()])
  assert.deepEqual(s.sent, ['one'])
})

test('a real alert never follows a redirect, and never waits without end', async t => {
  t.mock.method(console, 'error', () => {})
  const asked: RequestInit[] = [], cards: object[] = [], clock = { now: 0 }
  t.mock.method(globalThis, 'fetch', async (_: string, how: RequestInit) => { asked.push(how); return new Response(null, { status: 201 }) })
  const push = phonePush({ dir: mkdtempSync(join(tmpdir(), 'kage-push-')), now: () => clock.now, listed: () => true, ask: async q => q === 'settings' ? { notifications: true } : { rows: q === 'cards' ? cards : [] } })
  push.join('p1', address('one'))
  await push.look()
  cards.push(card)
  for (const at of [10_000, 40_000]) { clock.now = at; await push.look() }
  assert.equal(asked.length, 1)
  assert.equal(asked[0]!.redirect, 'error')
  assert.ok(asked[0]!.signal)
})

test('an alert that waits to go out again survives one look that missed its card', async t => {
  const s = setup(t)
  s.push.join('p1', address('one'))
  await s.later(0)
  s.hub.cards = [card]
  s.answers['one'] = 503
  await s.later(10)
  await s.later(30)
  s.answers['one'] = 201
  s.hub.cards = []
  await s.later(10)
  s.hub.cards = [card]
  await s.later(10)
  await s.later(30)
  assert.equal(s.sent.length, 2)
})

test('a phone can be removed while its address cannot be read', t => {
  const s = setup(t), file = join(s.dir, 'phone-alerts.json')
  s.push.join('p1', address('one'))
  chmodSync(file, 0)
  assert.doesNotThrow(() => s.make().leave('p1'))
  chmodSync(file, 0o600)
})

test('an old alert that could not go out never replaces a newer one for the same chat', async t => {
  const s = setup(t), working = { key: 'mac:1', state: 'working', replyAt: 5 }
  s.push.join('p1', address('one'))
  await s.later(0)
  s.hub.threads = [working]
  await s.later(10)
  s.hub.threads = [{ ...working, state: 'quiet', replyAt: 50 }]
  s.answers['one'] = 503
  await s.later(40)
  assert.deepEqual(s.urgent, ['normal'])
  s.answers['one'] = 201
  s.hub.cards = [card]
  s.clock.now += 1000
  s.hub.threads = [{ ...working, state: 'quiet', replyAt: 50 }]
  s.answers['one'] = 503
  for (let i = 0; i < 3; i++) await s.later(9)
  s.answers['one'] = 201
  s.urgent.length = 0
  for (let i = 0; i < 30; i++) await s.later(20)
  assert.deepEqual(s.urgent, ['high'])
})

test('a card that still waits goes out later, also when a newer question in its chat was answered first', async t => {
  const s = setup(t)
  s.push.join('p1', address('one'))
  await s.later(0)
  s.hub.cards = [card]
  s.answers['one'] = 503
  for (let i = 0; i < 3; i++) await s.later(10)
  s.hub.waiting = [{ when: 'x', thread: 'mac:1' }]
  for (let i = 0; i < 3; i++) await s.later(10)
  s.hub.waiting = []
  s.answers['one'] = 201
  s.sent.length = 0
  for (let i = 0; i < 20; i++) await s.later(20)
  assert.deepEqual(s.sent, ['one'])
})

test('an address on the list that is not at a push service is never called', async t => {
  const s = setup(t), file = join(s.dir, 'phone-alerts.json')
  s.push.join('p1', address('one'))
  writeFileSync(file, readFileSync(file, 'utf8').replace('fcm.googleapis.com', 'evil.example'), { mode: 0o600 })
  const again = s.make()
  await again.look()
  s.hub.cards = [card]
  for (let i = 0; i < 4; i++) { s.clock.now += 15_000; await again.look() }
  assert.deepEqual(s.sent, [])
  assert.doesNotMatch(readFileSync(file, 'utf8'), /evil/)
})

test('a saved phone defaults to detail and another can hide it, including on retry', async t => {
  const s = setup(t), second = address('two')
  s.push.join('p1', address('one'))
  s.push.join('p2', { ...second, previews: false })
  const push = s.make()
  await push.look()
  const emoji = '👩🏽‍🌾'.repeat(2000)
  s.hub.threads = [{ key: 'mac:mint', state: 'working' }]
  await push.look()
  s.hub.threads = [{ key: 'mac:mint', state: 'quiet', title: emoji, preview: emoji, replyAt: 42 }]
  s.answers.two = 503
  s.clock.now += 31000
  await push.look()
  assert.equal(s.sizes.length, 2)
  assert.ok(s.sizes[0]! <= 4096 && s.sizes[0]! > s.sizes[1]!)
  push.join('p2', { ...second, previews: true })
  s.clock.now += 10000
  await push.look()
  assert.equal(s.sizes[2], s.sizes[0])
})

test('a phone gets the masked question, never the raw one', async t => {
  const sent = async (row: object) => {
    const s = setup(t)
    s.push.join('p1', address('one'))
    await s.later(0)
    s.hub.waiting = [{ when: 'noon', thread: 'mac:mint', ...row }]
    await s.later(1)
    await s.later(20)
    return s.sizes[0]
  }
  const masked = 'Is [secret] right?'
  assert.ok(await sent({ what: masked }))
  assert.equal(await sent({ what: 'Is fernpass-fernpass-fernpass right?', alertQuestion: masked }), await sent({ what: masked }))
})

test('even a chat key too long to fit cannot overflow a push', async t => {
  const s = setup(t)
  s.push.join('p1', address('one'))
  await s.later(0)
  s.hub.waiting = [{ when: 'noon', thread: 'mac:' + '🌿'.repeat(1200), what: 'Plant mint?' }]
  await s.later(1)
  await s.later(20)
  assert.ok(s.sizes[0]! <= 4096)
})

test('default previews keep the old phone file shape even after turning previews back on', t => {
  const s = setup(t), phone = address('fern')
  const saved = () => readFileSync(join(s.dir, 'phone-alerts.json'), 'utf8')
  for (const previews of [true, false, true]) {
    assert.equal(s.push.join('p1', { ...phone, previews }), true)
    if (previews) assert.doesNotMatch(saved(), /"previews"/)
    else assert.match(saved(), /"previews":false/)
  }
})

test('saving another phone also drops an old explicit default', t => {
  const s = setup(t), file = join(s.dir, 'phone-alerts.json')
  s.push.join('p1', address('fern'))
  writeFileSync(file, readFileSync(file, 'utf8').replace('"p1":{', '"p1":{"previews":true,'))
  s.make().join('p2', address('mint'))
  const saved = readFileSync(file, 'utf8')
  assert.match(saved, /"p1"/)
  assert.doesNotMatch(saved, /"previews"/)
})
