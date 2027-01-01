import { test, mock, after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MAX_STAND_IN_REPLIES } from '../../core/whatsapp.ts'
import { startWhatsApp } from '../whatsapp.ts'

const root = mkdtempSync(join(tmpdir(), 'kage-wa-stand-in-'))
const FRIEND = '15550000002@c.us', PATH = process.env.PATH
before(() => { process.env.PATH = `${root}/bin:${PATH}` })
after(() => { process.env.PATH = PATH; rmSync(root, { recursive: true, force: true }) })
mkdirSync(join(root, 'bin'))
writeFileSync(join(root, 'bin', 'claude'), `#!/bin/sh
asked=$(cat)
case "$*" in *"You check one WhatsApp message"*)
  echo "$asked" >> "$KAGE_TEST_WORLD/guard-asked"
  while [ -e "$KAGE_TEST_WORLD/guard-waits" ]; do sleep 0.02; done
  echo SEND; exit 0;;
esac
echo "$*" >> "$KAGE_TEST_WORLD/stand-in-asked"
while [ -e "$KAGE_TEST_WORLD/stand-in-waits" ]; do sleep 0.02; done
[ -e "$KAGE_TEST_WORLD/claude-fails" ] && exit 1
[ -e "$KAGE_TEST_WORLD/claude-empty" ] && exit 0
echo "stand-in here"
`, { mode: 0o755 })
let port = 27000 + Math.floor(Math.random() * 2000), n = 0

async function until(ok: () => boolean, what: string) {
  for (let i = 0; i < 250; i++) { if (ok()) return; await new Promise(r => setTimeout(r, 20)) }
  assert.fail(`never happened: ${what}`)
}
const pause = () => new Promise(r => setTimeout(r, 300))

function chat(store = new Map<string, unknown>()) {
  const dir = join(root, `w${++n}`), sent: string[] = [], told: string[] = [], tasks: { content: string; source?: string }[] = []
  mkdirSync(dir)
  process.env.KAGE_TEST_WORLD = dir
  const world: { historyFails: boolean; sendFails: boolean; name?: string; telling?: () => Promise<boolean>; reading?: () => Promise<void>; missed?: object[]; rows?: object[] } = { historyFails: false, sendFails: false }
  mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname
    if (path === '/api/default/chats/all/messages') return Response.json(world.missed ?? [])
    if (path.endsWith('/messages')) await world.reading?.()
    if (path.endsWith('/messages')) return world.historyFails ? new Response('no', { status: 500 }) : Response.json(world.rows ?? [{ fromMe: false, body: 'are we on for friday' }])
    if (path === '/api/default/chats/overview' && world.name) return Response.json([{ id: '15550000003@c.us', name: 'Wrong chat' }, { id: new URL(url).searchParams.get('ids'), name: world.name }])
    if (path === '/api/sendText') {
      if (world.sendFails) return new Response('no', { status: 500 })
      sent.push((JSON.parse(String(init!.body)) as { text: string }).text.split('\n')[0]!)
    }
    return Response.json({})
  })
  const hookPort = port++
  const w = startWhatsApp({
    dir, name: 'kage', owner: 'Sam', memory: join(dir, 'memory'), hearing: undefined,
    waha: { WHATSAPP_HOOK_HMAC_KEY: 'test-hmac', WAHA_API_KEY: 'test-key' }, whatsapp: { wahaUrl: 'http://waha.test.invalid', hookPort },
    inbox: { take: () => true, handled: () => {}, has: () => false } as never, saved: { load: name => store.get(name), save: (name, value) => { if (value === undefined) store.delete(name); else store.set(name, value) } },
    onTask: t => void tasks.push(t), notify: async t => { told.push(t); return world.telling ? world.telling() : true },
  })
  after(() => w.close())
  let id = 0
  const says = async (fromMe: boolean, body: string, from = FRIEND) => {
    const event = JSON.stringify({ event: 'message.any', payload: { id: `m${++id}`, from, fromMe, body, timestamp: Math.floor(Date.now() / 1000) } })
    const post = () => new Promise<boolean>(done => request({ host: '127.0.0.1', port: hookPort, path: '/waha', method: 'POST', headers: { 'x-webhook-hmac': createHmac('sha512', 'test-hmac').update(event).digest('hex') } }, r => { r.resume(); r.on('end', () => done(true)) }).on('error', () => done(false)).end(event))
    for (let tries = 0; !(await post()) && tries < 50; tries++) await new Promise(r => setTimeout(r, 20))
    await new Promise(r => setTimeout(r, 50))
  }
  const file = (name: string) => join(dir, name)
  return {
    sent, told, tasks, world, w, ownerSays: (body: string, where?: string) => says(true, body, where), friendSays: (body: string) => says(false, body),
    set: (name: string) => writeFileSync(file(name), ''), unset: (name: string) => rmSync(file(name), { force: true }), has: (name: string) => existsSync(file(name)),
    store, asked: (who: 'guard' | 'stand-in') => existsSync(file(`${who}-asked`)) ? readFileSync(file(`${who}-asked`), 'utf8') : '',
    endTask: () => w.taskOver(FRIEND, tasks.at(-1)!.source ?? '', true), dieTask: () => w.taskOver(FRIEND, tasks.at(-1)!.source ?? '', false),
    handOver: () => w.takeOver(FRIEND),
    async armed() {
      await says(true, '@kage take over')
      assert.equal((await w.takeOver(FRIEND)).isError, undefined)
      assert.match(told.pop()!, /I now answer new messages/)
      w.taskOver(FRIEND, tasks.at(-1)!.source ?? '', true)
    },
  }
}

test('a friend who writes while the task works gets one answer: the reply of the task', async () => {
  const c = chat()
  await c.ownerSays('@kage tell him friday works')
  await c.handOver()
  await c.friendSays('so, friday?')
  await pause()
  assert.deepEqual(c.sent, [])
  await c.w.send(`wa:${FRIEND}`, 'friday works')
  c.endTask()
  await pause()
  assert.deepEqual(c.sent, ['friday works'])
})

test('when the task ends with no reply, the stand-in answers the friend who waited', async () => {
  const c = chat()
  await c.ownerSays('@kage take over')
  await c.handOver()
  await c.friendSays('so, friday?')
  await pause()
  assert.deepEqual(c.sent, [])
  c.endTask()
  await until(() => c.sent.length > 0, 'the stand-in answered')
  assert.deepEqual(c.sent, ['stand-in here'])
})

test('the owner who types while the stand-in reply is in the guard takes the chat back, and nothing is sent', async () => {
  const c = chat()
  await c.armed()
  c.set('guard-waits')
  await c.friendSays('so, friday?')
  await until(() => c.has('guard-asked'), 'the guard was asked')
  await c.ownerSays('I am here, yes friday')
  c.unset('guard-waits')
  await pause()
  assert.deepEqual([c.sent, c.told], [[], []])
})

test('a new tag while the stand-in reply is in the guard drops that reply, and the friend is not forgotten if the new task sends nothing', async () => {
  const c = chat()
  await c.armed()
  c.set('guard-waits')
  await c.friendSays('so, friday?')
  await until(() => c.has('guard-asked'), 'the guard was asked')
  await c.ownerSays('@kage say friday is off')
  c.unset('guard-waits')
  await pause()
  assert.deepEqual(c.sent, [])
  c.endTask()
  await until(() => c.sent.length > 0, 'the stand-in answered')
  assert.deepEqual(c.sent, ['stand-in here'])
})

test('a chat that cannot be read gets no stand-in message', async () => {
  const c = chat()
  await c.armed()
  c.world.historyFails = true
  await c.friendSays('so, friday?')
  await pause()
  assert.deepEqual(c.sent, [])
})

test('a task for a chat that cannot be read says so, in place of an empty chat', async t => {
  const c = chat(), lines: string[] = []
  t.mock.method(console, 'error', (...a: unknown[]) => { lines.push(a.map(String).join(' ')) })
  c.world.historyFails = true
  await c.ownerSays('@kage sum this up')
  assert.match(c.tasks[0]!.content, /could not read this chat/)
  assert.doesNotMatch(c.tasks[0]!.content, /Chat so far/)
  assert.ok(lines.some(l => /whatsapp chat could not be read/.test(l)))
  assert.doesNotMatch(lines.join('\n'), /15550000002/)
})

test('a stand-in that fails tells the owner whose message waits, once per chat in an hour', async t => {
  const c = chat()
  await c.armed()
  c.set('claude-fails')
  await c.friendSays('so, friday?')
  await until(() => c.told.length > 0, 'the owner was told')
  assert.match(c.told[0]!, /a WhatsApp chat \(your last tag there: "take over"\).*claude exited 1/)
  assert.doesNotMatch(c.told[0]!, /15550000002/)
  await c.friendSays('hello?')
  await pause()
  assert.deepEqual([c.sent, c.told.length], [[], 1])
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + 61 * 60_000)
  await c.armed()
  await c.friendSays('are you there?')
  await until(() => c.told.length > 1, 'the owner was told again after an hour')
})

test('a stand-in message WhatsApp does not take is told to the owner', async () => {
  const c = chat()
  await c.armed()
  c.world.sendFails = true
  await c.friendSays('so, friday?')
  await until(() => c.told.length > 0, 'the owner was told')
  assert.match(c.told[0]!, /WAHA \/api\/sendText 500/)
})

test('each message that goes out leaves one log line, with no number and no text in it', async t => {
  const lines: string[] = []
  t.mock.method(console, 'error', (...a: unknown[]) => { lines.push(a.map(String).join(' ')) })
  const c = chat()
  await c.armed()
  await c.friendSays('so, friday?')
  await until(() => c.sent.length > 0, 'the stand-in answered')
  await c.w.send(`wa:${FRIEND}`, 'friday works')
  await pause()
  assert.deepEqual(lines.flatMap(l => /whatsapp (?:reply|stand-in) sent in [0-9a-f]{8}$/.exec(l) ?? []).map(l => l.replace(/ [0-9a-f]{8}$/, '')), ['whatsapp stand-in sent in', 'whatsapp reply sent in'])
  assert.equal(lines.filter(l => / sent /.test(l)).length, 2)
  assert.doesNotMatch(lines.join('\n'), /15550000002|friday works|stand-in here/)
})

test('the owner is told the name of the chat, and no log line holds it', async t => {
  const c = chat(), lines: string[] = []
  t.mock.method(console, 'error', (...a: unknown[]) => { lines.push(a.map(String).join(' ')) })
  assert.equal(c.w.chatWords(FRIEND), 'a WhatsApp chat')
  c.world.name = 'Sam Lee'
  await c.armed()
  await until(() => c.w.chatWords(FRIEND) === 'the WhatsApp chat "Sam Lee"', 'the name was read')
  c.set('claude-fails')
  await c.friendSays('so, friday?')
  await until(() => c.told.length > 0, 'the owner was told')
  assert.match(c.told[0]!, /the WhatsApp chat "Sam Lee"/)
  assert.doesNotMatch(c.tasks[0]!.content, /Sam Lee/)
  assert.doesNotMatch(lines.join('\n'), /Sam Lee|15550000002|take over/)
})

test('a tag alone gets no stand-in: a friend who writes later gets no answer, also while and after the task runs', async () => {
  const c = chat()
  await c.ownerSays('@kage check the payment and tell me')
  await c.friendSays('hello?')
  c.endTask()
  await c.friendSays('are you there?')
  await pause()
  assert.deepEqual([c.sent, c.told], [[], []])
})

test('a friend who wrote before the task took the chat over gets an answer when that task sends nothing', async () => {
  const c = chat()
  await c.ownerSays('@kage take care of this one')
  await c.friendSays('so, friday?')
  await c.handOver()
  c.endTask()
  await until(() => c.sent.length > 0, 'the stand-in answered')
  assert.deepEqual(c.sent, ['stand-in here'])
})

test('a hand-over ends after its hour', async t => {
  const c = chat()
  await c.armed()
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + 61 * 60_000)
  await c.friendSays('so, friday?')
  await pause()
  assert.deepEqual(c.sent, [])
})

test('when the hour ends before the friend got an answer, the owner is told once that they still wait', async t => {
  for (const during of ['stand-in', 'guard', 'task'] as const) {
    const c = chat(), now = Date.now()
    await c.armed()
    if (during === 'task') await c.ownerSays('@kage look at the calendar')
    else c.set(`${during}-waits`)
    await c.friendSays('so, friday?')
    if (during !== 'task') await until(() => c.asked(during) !== '', `the ${during} was asked`)
    const clock = t.mock.method(Date, 'now', () => now + 61 * 60_000)
    if (during === 'task') c.endTask()
    else c.unset(`${during}-waits`)
    await until(() => c.told.length > 0, `the owner was told, ${during}`)
    await c.friendSays('hello?')
    c.endTask()
    await pause()
    clock.mock.restore()
    assert.deepEqual([c.sent, c.told.length], [[], 1], during)
    assert.match(c.told[0]!, /I stopped answering in .*hour.*still waits/)
  }
})

test('the end of the hour is not told again for a later tag', async t => {
  const c = chat(), now = Date.now()
  await c.armed()
  t.mock.method(Date, 'now', () => now + 61 * 60_000)
  await c.ownerSays('@kage check the calendar and tell only me')
  await c.friendSays('so, friday?')
  c.endTask()
  await pause()
  assert.deepEqual([c.sent, c.told], [[], []])
})

test('a chat is not taken over when the owner cannot be told, or types while being told', async () => {
  const c = chat()
  await c.ownerSays('@kage take care of this one')
  c.world.telling = async () => false
  assert.equal((await c.handOver()).isError, true)
  c.world.telling = async () => { await c.ownerSays('I am here'); return true }
  assert.match((await c.handOver()).text, /theirs again/)
  c.endTask()
  await c.friendSays('so, friday?')
  await pause()
  assert.deepEqual(c.sent, [])
})

test('a reply to a channel or a broadcast list never goes out, and the owner gets its text', async () => {
  const c = chat()
  for (const to of ['120363000000000001@newsletter', '1700000000@broadcast']) await c.w.send(`wa:${to}`, 'friday works')
  assert.deepEqual(c.sent, [])
  assert.equal(c.told.length, 2)
  for (const line of c.told) assert.match(line, /channel or a broadcast list[^]*friday works/)
})

test('a held message names the chat to the owner, never its number', async () => {
  const c = chat()
  c.world.name = 'Sam Lee'
  await c.ownerSays('@kage tell him')
  await until(() => c.w.chatWords(FRIEND).includes('Sam Lee'), 'the name was read')
  await c.w.send(`wa:${FRIEND}`, `the key is ${'AKIA' + 'ABCDEFGHIJKLMNOP'}`)
  assert.match(c.told[0]!, /Held a WhatsApp message to the WhatsApp chat "Sam Lee"/)
  assert.doesNotMatch(c.told[0]!.split('\n')[0]!, /15550000002/)
})

const isWords = /answer new messages in a WhatsApp chat .* as you, for an hour.*type in that chat yourself.*stop/

test('a chat handed over from the owner own task is answered, and the owner is told once how to stop it', async () => {
  const c = chat()
  await c.ownerSays('@kage take care of this one')
  assert.equal((await c.w.takeOver(FRIEND)).isError, undefined)
  assert.equal((await c.w.takeOver(FRIEND)).isError, undefined)
  assert.equal(c.told.length, 1)
  assert.match(c.told[0]!, isWords)
  c.endTask()
  await c.friendSays('so, friday?')
  await until(() => c.sent.length > 0, 'the stand-in answered')
  await c.ownerSays('@kage keep it short')
  assert.equal((await c.w.takeOver(FRIEND)).isError, undefined)
  assert.equal(c.told.length, 1)
})

test('only a tag whose task runs now can hand a chat over', async () => {
  const c = chat()
  assert.equal((await c.w.takeOver(FRIEND)).isError, true)
  await c.ownerSays('@kage take care of this one')
  assert.equal((await c.w.takeOver('15550000003@c.us')).isError, true)
  c.endTask()
  assert.equal((await c.w.takeOver(FRIEND)).isError, true)
  await c.ownerSays('@kage take care of this one')
  await c.ownerSays('never mind, I am here')
  assert.equal((await c.w.takeOver(FRIEND)).isError, true)
  await c.w.replay('wa:m9', JSON.stringify({ id: 'm9', from: FRIEND, fromMe: true, body: '@kage take care of this one' }))
  assert.equal((await c.w.takeOver(FRIEND)).isError, true)
  await c.w.replay('wa:g1', JSON.stringify({ id: 'g1', from: '120363000000000001@g.us', fromMe: true, body: '@kage take care of this one' }))
  assert.equal((await c.w.takeOver('120363000000000001@g.us')).isError, true)
  assert.deepEqual(c.told, [])
})

test('a hand-over the owner said to stop is over, also for a message already in the guard', async () => {
  const c = chat()
  await c.ownerSays('@kage take care of this one')
  await c.w.takeOver(FRIEND)
  c.endTask()
  c.set('guard-waits')
  await c.friendSays('so, friday?')
  await until(() => c.has('guard-asked'), 'the guard was asked')
  assert.match(c.w.stopAnswering(FRIEND).text, /stopped/)
  c.unset('guard-waits')
  await pause()
  await c.friendSays('hello?')
  await pause()
  assert.deepEqual(c.sent, [])
  assert.equal(c.w.stopAnswering(FRIEND).isError, true)
})

test('a later tag keeps the limits of the hand-over: the stand-in and the guard see every ask since then, in order', async () => {
  const c = chat()
  await c.ownerSays('@kage an old ask about a parcel')
  c.endTask()
  await c.ownerSays('@kage take care of this, never tell him I am in Goa')
  await c.ownerSays('@kage and no promises')
  await c.handOver()
  c.w.taskOver(FRIEND, c.tasks[1]!.source!, true)
  c.endTask()
  await c.ownerSays('@kage check his payment and tell me')
  c.endTask()
  await c.friendSays('where are you?')
  await until(() => c.sent.length > 0, 'the stand-in answered')
  for (const who of ['stand-in', 'guard'] as const) {
    assert.match(c.asked(who), /never tell him I am in Goa.*and no promises.*check his payment and tell me/)
    assert.doesNotMatch(c.asked(who), /parcel/)
  }
})

test('a tag that says stop ends the hand-over at once, before any task reads it', async () => {
  const c = chat()
  await c.armed()
  await c.ownerSays('@kage please Stop answering here')
  assert.match(c.told.join('\n'), /I stopped answering in .*you said stop/)
  c.endTask()
  await c.friendSays('so, friday?')
  await pause()
  assert.deepEqual([c.sent, c.told.length], [[], 1])
})

test('a stop that comes before the task took the chat over keeps it from being taken over', async () => {
  const c = chat()
  await c.ownerSays('@kage take care of this one')
  await c.ownerSays('@kage stop')
  assert.equal((await c.handOver()).isError, true)
  assert.deepEqual(c.told, [])
})

test('a task that dies ends the hand-over and tells the owner, and the end of a task nobody tagged does not', async () => {
  const c = chat()
  await c.armed()
  c.w.taskOver(FRIEND, 'job:1', false)
  assert.deepEqual(c.told, [])
  await c.ownerSays('@kage check his payment and tell me')
  await c.friendSays('so, friday?')
  c.dieTask()
  assert.match(c.told[0]!, /I stopped answering in .*did not finish/)
  await c.friendSays('hello?')
  await pause()
  assert.deepEqual([c.sent, c.told.length], [[], 1])
})

test('a reply of a task does not go out when the owner typed or tagged in that chat while it was checked, and they get its text', async () => {
  for (const words of ['never mind, I told him', '@kage wait, not friday']) {
    const c = chat()
    await c.ownerSays('@kage tell him friday works')
    c.set('guard-waits')
    const sending = c.w.send(`wa:${FRIEND}`, 'friday works')
    await until(() => c.has('guard-asked'), 'the guard was asked')
    await c.ownerSays(words)
    c.unset('guard-waits')
    await sending
    assert.deepEqual(c.sent, [], words)
    assert.match(c.told[0]!, /Held .*you wrote there.*[^]*friday works/)
  }
})

test('a reply of a task does not go out when the owner typed in that chat before the task sent it, in a group too', async () => {
  for (const where of [FRIEND, '15550000004@g.us']) {
    const c = chat()
    await c.ownerSays('@kage tell him friday works', where)
    await c.ownerSays('never mind, I told him', where)
    await c.w.send(`wa:${where}`, 'friday works', [c.tasks[0]!.source!])
    assert.deepEqual(c.sent, [], where)
    assert.match(c.told[0]!, /Held .*you wrote there.*[^]*friday works/)
  }
})

test('a reply counts from the latest tag its task has read: a later tag it has not read holds it, one it has read does not', async () => {
  for (const [readIt, goesOut] of [[true, true], [false, false], [undefined, false]] as const) {
    const c = chat()
    await c.ownerSays('@kage tell him friday works')
    await c.ownerSays('@kage and that I bring the car')
    const [first, second] = c.tasks.map(t => t.source!)
    await c.w.send(`wa:${FRIEND}`, 'friday works', readIt === undefined ? [] : readIt ? [first!, second!] : [first!])
    assert.deepEqual(c.sent, goesOut ? ['friday works'] : [], `read the second: ${readIt}`)
    assert.equal(c.told.length, goesOut ? 0 : 1)
  }
})

test('what the owner typed after the hand-over ends it, also when no webhook brought it', async () => {
  const sentAt = (seconds: number) => Math.floor(Date.now() / 1000) + seconds
  const typed = { id: 'missed1', from: FRIEND, fromMe: true, source: 'app', body: 'I am here' }
  const rows = { after: { ...typed, timestamp: sentAt(1) }, before: { ...typed, timestamp: sentAt(-120) }, own: { ...typed, source: 'api', timestamp: sentAt(1) } }
  for (const [when, row] of Object.entries(rows)) {
    const c = chat()
    await c.w.catchUp()
    await c.armed()
    await c.ownerSays('@kage tell him friday works')
    c.world.missed = [row]
    await c.w.catchUp()
    await c.w.send(`wa:${FRIEND}`, 'friday works', [c.tasks.at(-1)!.source!])
    c.endTask()
    await c.friendSays('so, friday?')
    await pause()
    assert.deepEqual(c.sent, when === 'after' ? [] : ['friday works', 'stand-in here'], when)
  }
})

test('a tag that runs again after a pause keeps its place: what the owner typed in the pause holds the reply, the second run does not', async () => {
  for (const typed of [true, false]) {
    const c = chat()
    await c.ownerSays('@kage tell him friday works')
    if (typed) await c.ownerSays('never mind, I told him')
    await c.w.replay('wa:m1', JSON.stringify({ id: 'm1', from: FRIEND, fromMe: true, body: '@kage tell him friday works', timestamp: Math.floor(Date.now() / 1000) }))
    assert.equal(c.tasks.length, 2)
    await c.w.send(`wa:${FRIEND}`, 'friday works', ['wa:m1'])
    assert.deepEqual([c.sent, c.told.length], typed ? [[], 1] : [['friday works'], 0], `typed: ${typed}`)
    if (typed) assert.match(c.told[0]!, /Held .*you wrote there.*[^]*friday works/)
  }
})

test('a second run of a tag does not hold the reply to another tag', async () => {
  const c = chat()
  await c.ownerSays('@kage tell him friday works')
  await c.ownerSays('@kage and that I bring the car')
  await c.w.replay('wa:m1', JSON.stringify({ id: 'm1', from: FRIEND, fromMe: true, body: '@kage tell him friday works' }))
  await c.w.send(`wa:${FRIEND}`, 'I bring the car', ['wa:m2'])
  assert.deepEqual([c.sent, c.told], [['I bring the car'], []])
})

test('a reply for a tag from before a restart is held when the owner wrote there since', async () => {
  const c = chat()
  await c.ownerSays('never mind, I told him')
  await c.w.send(`wa:${FRIEND}`, 'friday works', ['wa:from-before'])
  assert.deepEqual([c.sent, c.told.length], [[], 1])
})

test('after a restart, a reply for a tag this run never heard is held, and a new tag gets its answer', async () => {
  const c = chat()
  await c.w.send(`wa:${FRIEND}`, 'friday works', ['wa:from-before'])
  assert.deepEqual(c.sent, [])
  assert.match(c.told[0]!, /Held .*may have written there.*[^]*friday works/)
  await c.w.send(`wa:${FRIEND}`, 'friday works', [])
  assert.deepEqual([c.sent, c.told.length], [[], 2])
  await c.ownerSays('@kage tell him saturday works')
  await c.w.send(`wa:${FRIEND}`, 'saturday works', ['wa:from-before', c.tasks[0]!.source!])
  assert.deepEqual([c.sent, c.told.length], [['saturday works'], 2])
})

test('a tag that first runs after a restart is answered only when the chat shows no later words of the owner', async () => {
  const at = Math.floor(Date.now() / 1000) - 60, p = { id: 'r1', from: FRIEND, fromMe: true, body: '@kage tell him friday works', timestamp: at }
  const later = { id: 'r2', fromMe: true, source: 'app', body: 'never mind', timestamp: at + 5 }
  const chats: [string, object[] | undefined, boolean][] = [
    ['own words after it', [later, p], false], ['own words before it', [p, { ...later, timestamp: at - 5 }], true],
    ['words Kage sent', [{ ...later, source: 'api' }, p], true], ['words of the friend', [{ ...later, fromMe: false }, p], true], ['a chat that cannot be read', undefined, false],
  ]
  for (const missed of [true, false]) for (const [what, rows, goesOut] of chats) {
    const c = chat()
    c.world.rows = rows
    c.world.historyFails = !rows
    if (missed) {
      c.store.set('whatsapp-heard-up-to', Date.now() - 120_000)
      c.world.missed = [p]
      await c.w.catchUp()
    } else await c.w.replay('wa:r1', JSON.stringify(p))
    await c.w.send(`wa:${FRIEND}`, 'friday works', ['wa:r1'])
    assert.deepEqual([c.sent, c.told.length], goesOut ? [['friday works'], 0] : [[], 1], `${what}, missed: ${missed}`)
  }
})

test('a session that cannot say which tags it read counts from the newest tag it was given', async () => {
  const c = chat()
  await c.w.send(`wa:${FRIEND}`, 'friday works')
  assert.deepEqual([c.sent, c.told.length], [[], 1])
  await c.ownerSays('@kage tell him friday works')
  await c.ownerSays('@kage and that I bring the car')
  await c.w.send(`wa:${FRIEND}`, 'friday works')
  assert.deepEqual([c.sent, c.told.length], [['friday works'], 1])
  let read = () => {}
  c.world.reading = () => new Promise(done => { read = done })
  await c.ownerSays('@kage stop, do not send that')
  await c.w.send(`wa:${FRIEND}`, 'I bring the car', undefined)
  assert.deepEqual([c.sent.length, c.told.length], [1, 2])
  c.world.reading = undefined
  read()
  await until(() => c.tasks.length === 3, 'the session was given the tag')
  await c.ownerSays('never mind')
  await c.w.send(`wa:${FRIEND}`, 'ok')
  assert.deepEqual([c.sent.length, c.told.length], [1, 3])
})

test('the result of work a tag started goes out after its turn is over, unless the owner wrote there since', async () => {
  const c = chat()
  await c.ownerSays('@kage ask the helper and tell him')
  c.endTask()
  await c.w.send(`wa:${FRIEND}`, 'friday works', [])
  assert.deepEqual([c.sent, c.told], [['friday works'], []])
  await c.ownerSays('never mind, I told him')
  await c.w.send(`wa:${FRIEND}`, 'friday works', [])
  assert.deepEqual([c.sent.length, c.told.length], [1, 1])
})

test('a restart ends a hand-over, and the owner is told once, by the name of the chat', async () => {
  const c = chat()
  c.world.name = 'Sam Lee'
  await c.ownerSays('@kage take care of this one')
  await until(() => c.w.chatWords(FRIEND).includes('Sam Lee'), 'the name was read')
  await c.handOver()
  c.endTask()
  const after = chat(c.store)
  assert.equal(after.told.length, 1)
  assert.match(after.told[0]!, /I stopped answering in the WhatsApp chat "Sam Lee": .*restarted.*hand it over again/)
  await after.friendSays('so, friday?')
  await pause()
  assert.deepEqual(after.sent, [])
  assert.deepEqual(chat(c.store).told, [])
})

test('a restart says nothing about a hand-over that was already over', async t => {
  const stopped = chat()
  await stopped.armed()
  await stopped.ownerSays('I am here')
  assert.deepEqual(chat(stopped.store).told, [])
  const ended = chat(), now = Date.now()
  await ended.armed()
  t.mock.method(Date, 'now', () => now + 61 * 60_000)
  assert.deepEqual(chat(ended.store).told, [])
})

test('a question that comes while a reply is checked is answered when the chat is handed over, and told to the owner when it is not', async () => {
  for (const handed of [true, false]) {
    const c = chat()
    if (handed) await c.armed()
    await c.ownerSays('@kage tell him friday works')
    c.set('guard-waits')
    const sending = c.w.send(`wa:${FRIEND}`, 'friday works')
    await until(() => c.has('guard-asked'), 'the guard was asked')
    await c.friendSays('and can you bring the car?')
    c.unset('guard-waits')
    await sending
    c.endTask()
    if (handed) await until(() => c.sent.length > 1, 'the stand-in answered')
    else await until(() => c.told.length > 0, 'the owner was told')
    assert.deepEqual(c.sent, handed ? ['friday works', 'stand-in here'] : ['friday works'])
    if (!handed) assert.match(c.told[0]!, /wrote in a WhatsApp chat .*while my reply went out/)
  }
})

test('two quick messages get one answer, also when the second comes while the first answer is checked', async () => {
  for (const step of ['stand-in', 'guard'] as const) {
    const c = chat()
    await c.armed()
    c.set(`${step}-waits`)
    await c.friendSays('hey')
    await until(() => c.has(`${step}-asked`), 'the first answer was on its way')
    await c.friendSays('so, friday?')
    c.unset(`${step}-waits`)
    await until(() => c.sent.length > 0, 'the stand-in answered')
    await pause()
    assert.deepEqual(c.sent, ['stand-in here'], step)
  }
})

test('a friend who never pauses still gets answers, and each time an answer is written counts for the limit', async () => {
  const c = chat()
  await c.armed()
  c.world.reading = () => c.friendSays('and another thing')
  await c.friendSays('hey')
  await until(() => c.sent.length > 4, 'the stand-in answered')
  await until(() => c.told.length > 0, 'the limit was told')
  await pause()
  assert.equal(c.asked('guard').split('stand-in here').length - 1, 10)
  assert.equal(c.sent.length, 10)
  assert.equal(c.told.length, 1)
  assert.match(c.told[0]!, /I stopped answering in .*30 answers/)
})

test('an answer that no longer waits for the friend to pause still does not go out over the owner', async () => {
  const c = chat()
  await c.armed()
  let reads = 0
  c.world.reading = async () => { if (++reads < 3) await c.friendSays('and another thing'); else await c.ownerSays('I am here') }
  await c.friendSays('hey')
  await until(() => reads === 3, 'the third answer was on its way')
  await pause()
  assert.deepEqual([c.sent, c.told], [[], []])
})

test('an empty answer is told to the owner once', async () => {
  const c = chat()
  await c.armed()
  c.set('claude-empty')
  await c.friendSays('so, friday?')
  await until(() => c.told.length > 0, 'the owner was told')
  await c.friendSays('hello?')
  await pause()
  assert.match(c.told[0]!, /could not answer for you in .*empty/)
  assert.deepEqual([c.sent, c.told.length], [[], 1])
})

test('the message over the limit of answers ends the hand-over, and the owner is told once', async () => {
  const c = chat()
  await c.armed()
  for (let i = 1; i <= MAX_STAND_IN_REPLIES; i++) {
    await c.friendSays(`ping ${i}`)
    await until(() => c.sent.length === i, `answer ${i}`)
  }
  await c.friendSays('one more')
  await c.friendSays('and one more')
  await pause()
  assert.equal(c.sent.length, MAX_STAND_IN_REPLIES)
  assert.equal(c.told.length, 1)
  assert.match(c.told[0]!, /I stopped answering in .*30 answers/)
})

test('a second tag while the owner is being told does not turn the hand-over into a refusal', async () => {
  const c = chat()
  await c.ownerSays('@kage take care of this one')
  c.world.telling = async () => { await c.ownerSays('@kage and be nice'); return true }
  assert.equal((await c.handOver()).isError, undefined)
  assert.equal(c.told.length, 1)
  for (const t of c.tasks) c.w.taskOver(FRIEND, t.source!, true)
  await c.friendSays('so, friday?')
  await until(() => c.sent.length > 0, 'the stand-in answered')
})

test('a tag that is caught up or replayed is checked against its own words, and never hands the chat over', async () => {
  const c = chat()
  await c.ownerSays('@kage tell him the parcel is lost')
  c.endTask()
  c.store.set('whatsapp-heard-up-to', Date.now() - 60_000)
  c.world.missed = [{ id: 'late1', from: FRIEND, fromMe: true, body: '@kage tell him saturday', timestamp: Math.floor(Date.now() / 1000) }]
  await c.w.catchUp()
  assert.equal((await c.handOver()).isError, true)
  await c.w.send(`wa:${FRIEND}`, 'saturday it is')
  assert.match(c.asked('guard'), /instruction for this chat: tell him saturday\n/)
  const after = chat()
  await after.w.replay('wa:r1', JSON.stringify({ id: 'r1', from: FRIEND, fromMe: true, body: '@kage tell him sunday' }))
  await after.w.send(`wa:${FRIEND}`, 'sunday it is')
  assert.match(after.asked('guard'), /instruction for this chat: tell him sunday\n/)
})
