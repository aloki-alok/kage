import { test, mock, after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startWhatsApp } from '../whatsapp.ts'

const root = mkdtempSync(join(tmpdir(), 'kage-wa-stand-in-'))
const FRIEND = '15550000002@c.us', PATH = process.env.PATH
before(() => { process.env.PATH = `${root}/bin:${PATH}` })
after(() => { process.env.PATH = PATH; rmSync(root, { recursive: true, force: true }) })
mkdirSync(join(root, 'bin'))
writeFileSync(join(root, 'bin', 'claude'), `#!/bin/sh
cat > /dev/null
case "$*" in *"You check one WhatsApp message"*)
  touch "$KAGE_TEST_WORLD/guard-asked"
  while [ -e "$KAGE_TEST_WORLD/guard-waits" ]; do sleep 0.02; done
  echo SEND; exit 0;;
esac
[ -e "$KAGE_TEST_WORLD/claude-fails" ] && exit 1
echo "stand-in here"
`, { mode: 0o755 })
let port = 43000 + Math.floor(Math.random() * 2000), n = 0

async function until(ok: () => boolean, what: string) {
  for (let i = 0; i < 250; i++) { if (ok()) return; await new Promise(r => setTimeout(r, 20)) }
  assert.fail(`never happened: ${what}`)
}
const pause = () => new Promise(r => setTimeout(r, 300))

function chat(hearsTaskEnds = true) {
  const dir = join(root, `w${++n}`), sent: string[] = [], told: string[] = [], tasks: { content: string; source?: string }[] = []
  mkdirSync(dir)
  process.env.KAGE_TEST_WORLD = dir
  const world: { historyFails: boolean; sendFails: boolean; name?: string; telling?: () => Promise<boolean> } = { historyFails: false, sendFails: false }
  mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname
    if (path.endsWith('/messages')) return world.historyFails ? new Response('no', { status: 500 }) : Response.json([{ fromMe: false, body: 'are we on for friday' }])
    if (path === '/api/default/chats/overview' && world.name) return Response.json([{ id: '15550000003@c.us', name: 'Wrong chat' }, { id: new URL(url).searchParams.get('ids'), name: world.name }])
    if (path === '/api/sendText') {
      if (world.sendFails) return new Response('no', { status: 500 })
      sent.push((JSON.parse(String(init!.body)) as { text: string }).text.split('\n')[0]!)
    }
    return Response.json({})
  })
  const hookPort = port++
  const w = startWhatsApp({
    dir, name: 'kage', owner: 'Sam', hearsTaskEnds, memory: join(dir, 'memory'),
    waha: { WHATSAPP_HOOK_HMAC_KEY: 'test-hmac', WAHA_API_KEY: 'test-key' }, whatsapp: { wahaUrl: 'http://waha.test.invalid', hookPort },
    inbox: { take: () => true, handled: () => {}, has: () => false } as never, saved: { load: () => undefined, save: () => {} },
    onTask: t => void tasks.push(t), notify: async t => { told.push(t); return world.telling ? world.telling() : true },
  })
  after(() => w.close())
  let id = 0
  const says = async (fromMe: boolean, body: string) => {
    const event = JSON.stringify({ event: 'message.any', payload: { id: `m${++id}`, from: FRIEND, fromMe, body, timestamp: Math.floor(Date.now() / 1000) } })
    const post = () => new Promise<boolean>(done => request({ host: '127.0.0.1', port: hookPort, path: '/waha', method: 'POST', headers: { 'x-webhook-hmac': createHmac('sha512', 'test-hmac').update(event).digest('hex') } }, r => { r.resume(); r.on('end', () => done(true)) }).on('error', () => done(false)).end(event))
    for (let tries = 0; !(await post()) && tries < 50; tries++) await new Promise(r => setTimeout(r, 20))
    await new Promise(r => setTimeout(r, 50))
  }
  const file = (name: string) => join(dir, name)
  return {
    sent, told, tasks, world, w, ownerSays: (body: string) => says(true, body), friendSays: (body: string) => says(false, body),
    set: (name: string) => writeFileSync(file(name), ''), unset: (name: string) => rmSync(file(name), { force: true }), has: (name: string) => existsSync(file(name)),
    endTask: () => w.taskOver(FRIEND, tasks.at(-1)!.source ?? ''),
    handOver: () => w.takeOver(FRIEND),
    async armed() {
      await says(true, '@kage take over')
      assert.equal((await w.takeOver(FRIEND)).isError, undefined)
      assert.match(told.pop()!, /I now answer new messages/)
      w.taskOver(FRIEND, tasks.at(-1)!.source ?? '')
    },
  }
}

test('a friend who writes while the task works gets one answer: the reply of the task', async () => {
  const c = chat()
  await c.ownerSays('@kage tell him friday works')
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

test('on a hub that never hears a task end, the stand-in does not wait for one', async () => {
  const c = chat(false)
  await c.ownerSays('@kage take over')
  await c.handOver()
  await c.friendSays('so, friday?')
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

test('a chat is not taken over when the owner cannot be told, or types while being told', async () => {
  const c = chat()
  await c.ownerSays('@kage take care of this one')
  c.world.telling = async () => false
  assert.equal((await c.handOver()).isError, true)
  c.world.telling = async () => { await c.ownerSays('I am here'); return true }
  assert.equal((await c.handOver()).isError, true)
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
