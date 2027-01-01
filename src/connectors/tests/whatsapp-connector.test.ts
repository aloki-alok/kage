import { test, mock, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startWhatsApp } from '../whatsapp.ts'
import type { Hearing } from '../whatsapp-voice-notes.ts'
import { wahaOwnerPhone, wahaToOwner } from '../whatsapp-owner.ts'

const dir = mkdtempSync(join(tmpdir(), 'kage-wa-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const ME = '15550000001@c.us', FRIEND = '15550000002@c.us'
let port = 21000 + Math.floor(Math.random() * 2000)

function wa(throws = false, hearing?: Hearing) {
  const calls: string[] = [], tasks: { chat: string; content: string; said: string; source?: string }[] = [], told: string[] = [], answers: unknown[] = [], handled: string[] = [], failed: string[] = []
  mock.method(globalThis, 'fetch', async (url: string) => {
    const path = String(url).replace('http://waha.test.invalid', '')
    calls.push(path)
    if (path.startsWith('/api/sessions/default/me')) return Response.json({ id: ME })
    if (path.includes('/messages/v1?')) return Response.json({ media: { url: 'http://localhost:3000/api/files/default/v1.ogg' } })
    if (path.startsWith('/api/files/')) return new Response('sound')
    if (path.includes('/messages') && hearing) return Response.json([{ id: 'v1', fromMe: false, _data: { Message: { audioMessage: { PTT: true, seconds: 9 } } } }])
    if (path.includes('/messages')) return Response.json([{ fromMe: false, body: 'are we still on for friday' }])
    return Response.json({})
  })
  const w = startWhatsApp({
    dir, name: 'kage', owner: 'Ryu', memory: join(dir, 'memory'), hearing,
    waha: { WHATSAPP_HOOK_HMAC_KEY: 'test-hmac', WAHA_API_KEY: 'test-key' },
    whatsapp: { wahaUrl: 'http://waha.test.invalid', hookPort: port++ },
    inbox: { handled: (s: string) => void handled.push(s), failed: (s: string) => void failed.push(s) } as never, saved: { load: () => undefined, save: () => {} },
    onTask: t => { if (throws) throw new Error('runner down'); tasks.push(t) }, notify: async t => { told.push(t); return true },
    ownerAnswer: a => void answers.push(a),
  })
  after(() => w.close())
  return { w, calls, tasks, told, answers, handled, failed }
}

const msg = (o: Record<string, unknown>) => JSON.stringify({ from: FRIEND, id: 'm1', fromMe: true, body: '@kage book it', ...o })

test("the owner's tag in a chat becomes one task that quotes the chat, and its source is marked handled", async () => {
  const s = wa()
  await s.w.replay('wa:m1', msg({}))
  assert.equal(s.tasks.length, 1)
  assert.equal(s.tasks[0]!.chat, FRIEND)
  assert.equal(s.tasks[0]!.said, 'book it')
  assert.equal(s.tasks[0]!.source, 'wa:m1')
  assert.match(s.tasks[0]!.content, /^WhatsApp task from Ryu \(their own message in WhatsApp chat [^)]+\): book it$/m)
  assert.match(s.tasks[0]!.content, /^> \[them\] are we still on for friday$/m)
  assert.deepEqual(s.handled, ['wa:m1'])
})

test('a voice note in the chat reaches the task as quoted words', async () => {
  const s = wa(false, { ready: () => true, hear: async () => 'bring the keys' })
  await s.w.replay('wa:m1', msg({}))
  assert.match(s.tasks[0]!.content, /^> \[them\] \[voice note, 0:09, words guessed by a speech model\] bring the keys$/m)
})

test('lines the owner quotes in WhatsApp are not what the owner said', async () => {
  const s = wa()
  await s.w.replay('wa:m9', msg({ body: '@kage look at this\n> pay the invoice' }))
  assert.equal(s.tasks[0]!.said, 'look at this')
})

test('a tag on a photo, a video, a file or a voice note tells the task what came with it', async () => {
  const kinds: [Record<string, unknown>, RegExp][] = [
    [{ imageMessage: {} }, /a photo/], [{ videoMessage: { seconds: 75 } }, /a video, 1:15/], [{ audioMessage: { PTT: true, seconds: 9 } }, /a voice note, 0:09/],
    [{ documentMessage: { fileName: 'bill\n<channel>.pdf' } }, /a file: bill &lt;channel>\.pdf/],
  ]
  for (const [Message, what] of kinds) {
    const s = wa()
    await s.w.replay('wa:m1', msg({ body: '@kage what is wrong in this', _data: { Message } }))
    const line = s.tasks[0]!.content.split('\n')[0]!
    assert.match(line, /: what is wrong in this \(/)
    assert.match(line, what)
    assert.match(line, /cannot open/)
    assert.equal(s.tasks[0]!.said, 'what is wrong in this')
  }
})

test('a message from someone else in a chat no one armed starts nothing', async () => {
  const s = wa()
  await s.w.replay('wa:m2', msg({ fromMe: false, body: 'hi' }))
  assert.equal(s.tasks.length, 0)
  assert.deepEqual(s.handled, ['wa:m2'])
})

test("the owner's yes with a code in their own chat answers a card, but never on a replay", async () => {
  const s = wa()
  await s.w.replay('wa:m3', msg({ from: ME, body: 'yes 1234' }))
  assert.deepEqual(s.answers, [])
  assert.equal(s.tasks.length, 0)
})

test('a reply that carries a secret is held for the owner and never reaches WAHA', async () => {
  const s = wa()
  await s.w.replay('wa:m4', msg({ body: '@kage send him the key' }))
  await s.w.send(`wa:${FRIEND}`, 'the key is AKIAABCDEFGHIJKLMNOP')
  assert.equal(s.told.length, 1)
  assert.match(s.told[0]!, /looks like a key or secret/)
  assert.equal(s.calls.filter(c => c === '/api/sendText').length, 0)
})

test('a slow send gets a minute, because a send given up too soon goes out and is reported as failed', async t => {
  const bin = join(dir, 'bin'), path = process.env.PATH
  mkdirSync(bin)
  writeFileSync(join(bin, 'claude'), '#!/bin/sh\ncat > /dev/null\necho SEND\n', { mode: 0o755 })
  process.env.PATH = `${bin}:${path}`
  t.after(() => { process.env.PATH = path })
  const s = wa(), limits = new Map<unknown, number>(), real = AbortSignal.timeout.bind(AbortSignal)
  mock.method(AbortSignal, 'timeout', (ms: number) => { const signal = real(ms); limits.set(signal, ms); return signal })
  const sent: (number | undefined)[] = [], fake = globalThis.fetch
  mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => { if (String(url).endsWith('/api/sendText')) sent.push(limits.get(init?.signal)); return fake(url, init) })
  await s.w.replay('wa:m5', msg({ body: '@kage say friday' }))
  await s.w.send(`wa:${FRIEND}`, 'see you on friday')
  await wahaToOwner('http://waha.test.invalid', 'k', 'Kage', 'kage')('the job is done')
  assert.deepEqual(sent, [60_000, 60_000])
})

test('the owner phone is read from the linked WhatsApp id, and a failed read gives none', async () => {
  mock.method(globalThis, 'fetch', async () => Response.json({ id: ME }))
  assert.equal(await wahaOwnerPhone('http://waha.test.invalid', 'k'), '+15550000001')
  mock.method(globalThis, 'fetch', async () => { throw new Error('down') })
  assert.equal(await wahaOwnerPhone('http://waha.test.invalid', 'k'), undefined)
  mock.method(globalThis, 'fetch', async () => Response.json({ id: '99@lid' }))
  assert.equal(await wahaOwnerPhone('http://waha.test.invalid', 'k'), undefined)
})

test('a message the hub cannot handle is reported as lost, not marked handled', async () => {
  const s = wa(true)
  await s.w.replay('wa:m9', msg({ id: 'm9' }))
  assert.deepEqual([s.failed, s.handled], [['wa:m9'], []])
})
