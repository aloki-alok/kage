import { test, mock, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startWhatsApp, wahaOwnerPhone } from '../whatsapp.ts'

const dir = mkdtempSync(join(tmpdir(), 'kage-wa-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const ME = '15550000001@c.us', FRIEND = '15550000002@c.us'
let port = 41000 + Math.floor(Math.random() * 2000)

function wa() {
  const calls: string[] = [], tasks: { chat: string; content: string; source?: string }[] = [], told: string[] = [], answers: unknown[] = [], handled: string[] = []
  mock.method(globalThis, 'fetch', async (url: string) => {
    const path = String(url).replace('http://waha.test.invalid', '')
    calls.push(path)
    if (path.startsWith('/api/sessions/default/me')) return Response.json({ id: ME })
    if (path.includes('/messages')) return Response.json([{ fromMe: false, body: 'are we still on for friday' }])
    return Response.json({})
  })
  const w = startWhatsApp({
    dir, name: 'kage', owner: 'Ryu', memory: join(dir, 'memory'),
    waha: { WHATSAPP_HOOK_HMAC_KEY: 'test-hmac', WAHA_API_KEY: 'test-key' },
    whatsapp: { wahaUrl: 'http://waha.test.invalid', hookPort: port++ },
    inbox: { handled: (s: string) => void handled.push(s) } as never,
    onTask: t => void tasks.push(t), notify: t => void told.push(t),
    ownerAnswer: a => void answers.push(a),
  })
  after(() => w.close())
  return { w, calls, tasks, told, answers, handled }
}

const msg = (o: Record<string, unknown>) => JSON.stringify({ from: FRIEND, id: 'm1', fromMe: true, body: '@kage book it', ...o })

test("the owner's tag in a chat becomes one task that quotes the chat, and its source is marked handled", async () => {
  const s = wa()
  await s.w.replay('wa:m1', msg({}))
  assert.equal(s.tasks.length, 1)
  assert.equal(s.tasks[0]!.chat, FRIEND)
  assert.equal(s.tasks[0]!.source, 'wa:m1')
  assert.match(s.tasks[0]!.content, /^WhatsApp task from Ryu \(their own message in WhatsApp chat [^)]+\): book it$/m)
  assert.match(s.tasks[0]!.content, /^> \[them\] are we still on for friday$/m)
  assert.deepEqual(s.handled, ['wa:m1'])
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
  await s.w.send(`wa:${FRIEND}`, 'the key is AKIAABCDEFGHIJKLMNOP')
  assert.equal(s.told.length, 1)
  assert.match(s.told[0]!, /looks like a key or secret/)
  assert.equal(s.calls.filter(c => c === '/api/sendText').length, 0)
})

test('the owner phone is read from the linked WhatsApp id, and a failed read gives none', async () => {
  mock.method(globalThis, 'fetch', async () => Response.json({ id: ME }))
  assert.equal(await wahaOwnerPhone('http://waha.test.invalid', 'k'), '+15550000001')
  mock.method(globalThis, 'fetch', async () => { throw new Error('down') })
  assert.equal(await wahaOwnerPhone('http://waha.test.invalid', 'k'), undefined)
  mock.method(globalThis, 'fetch', async () => Response.json({ id: '99@lid' }))
  assert.equal(await wahaOwnerPhone('http://waha.test.invalid', 'k'), undefined)
})

function ownerDesk(o: { verdict?: string; answers?: Record<string, unknown> } = {}) {
  const sent: { chatId: string; text: string }[] = [], asked: string[] = []
  mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    const path = String(url).replace('http://waha.test.invalid', '')
    if (path === '/api/sendText') sent.push(JSON.parse(String(init?.body)))
    const answer = Object.entries(o.answers ?? {}).find(([start]) => path.startsWith(start))
    return Response.json(answer ? answer[1] : path.startsWith('/api/contacts/all') || path.includes('/messages') || path.endsWith('/groups') ? [] : {})
  })
  const w = startWhatsApp({
    dir, name: 'kage', owner: 'Ryu', memory: join(dir, 'memory'),
    waha: { WHATSAPP_HOOK_HMAC_KEY: 'test-hmac', WAHA_API_KEY: 'test-key' },
    whatsapp: { wahaUrl: 'http://waha.test.invalid', hookPort: port++ },
    inbox: { handled() {} } as never, onTask() {}, notify() {},
    ask: async g => { asked.push(g.system + g.prompt); return o.verdict ?? 'SEND' },
  })
  after(() => w.close())
  return { w, desk: w.desk, sent, asked }
}

test('one person saved under a phone id and a hidden id is one chat, and their own display name never picks one', async () => {
  const s = ownerDesk({ answers: {
    '/api/contacts/all': [{ id: FRIEND, name: 'Sam Test', pushname: 'sam' }, { id: '99@lid', name: 'Sam Test', pushname: 'sam' }, { id: '15550000009@c.us', name: 'Mom', pushname: 'Mom' }],
    '/api/default/lids/99': { lid: '99@lid', pn: FRIEND },
    '/api/default/groups': [{ JID: '1203630000@g.us', Name: 'Goa trip' }],
  } })
  assert.deepEqual(await s.desk.find('sam test'), { kind: 'one', chat: { chat: FRIEND, name: 'Sam Test' } })
  assert.deepEqual(await s.desk.find('goa trip'), { kind: 'one', chat: { chat: '1203630000@g.us', name: 'Goa trip' } })
  assert.equal((await s.desk.find('mom')).kind, 'unsure')
  assert.equal((await s.desk.find('nobody here')).kind, 'none')
})

test('a number must be on WhatsApp', async () => {
  assert.deepEqual(await ownerDesk({ answers: { '/api/contacts/check-exists': { numberExists: true, chatId: FRIEND } } }).desk.find('+1 555 000 0002'), { kind: 'one', chat: { chat: FRIEND, name: '+15550000002' } })
  assert.equal((await ownerDesk({ answers: { '/api/contacts/check-exists': { numberExists: false } } }).desk.find('+1 555 000 0002')).kind, 'none')
})

test('a message for the owner is checked against their words, and a held one never goes out', async () => {
  const held = ownerDesk({ verdict: 'HOLD: a price' })
  assert.deepEqual(await held.desk.send({ chat: FRIEND, text: 'it costs 5', asked: 'say hi', carryOn: 'x' }), { kind: 'held' })
  assert.deepEqual(held.sent, [])
  const s = ownerDesk()
  assert.deepEqual(await s.desk.send({ chat: FRIEND, text: 'running late', asked: 'tell them I am late' }), { kind: 'sent', carriesOn: false })
  assert.match(s.asked[0]!, /tell them I am late/)
  assert.equal(s.sent[0]!.chatId, FRIEND)
  assert.match(s.sent[0]!.text, /^running late\n\n_/)
})

test('a carried chat is answered under either id of that person until the owner types there, and a group never is', async () => {
  const s = ownerDesk({ answers: { '/api/default/lids/pn/': { lid: '77@lid', pn: FRIEND } } })
  const hears = async (o: Record<string, unknown>) => { await s.w.replay('wa:x', msg({ fromMe: false, body: 'when?', ...o })); await new Promise(r => setTimeout(r, 20)) }
  assert.deepEqual(await s.desk.send({ chat: FRIEND, text: 'lunch?', asked: 'ask them for lunch', carryOn: 'any day' }), { kind: 'sent', carriesOn: true })
  await hears({ from: '77@lid' })
  assert.deepEqual(s.sent.map(m => m.chatId), [FRIEND, '77@lid'])
  assert.match(s.asked.at(-1)!, /any day/)
  await hears({ from: FRIEND, fromMe: true, body: 'I will take it' })
  await hears({ from: '77@lid' })
  await hears({ from: FRIEND })
  assert.equal(s.sent.length, 2)
  assert.deepEqual(await s.desk.send({ chat: '1203630000@g.us', text: 'hi', asked: 'x', carryOn: 'y' }), { kind: 'sent', carriesOn: false })
  await hears({ from: '1203630000@g.us' })
  assert.equal(s.sent.length, 3)
})

test('a bridge that gives the same full page of contacts every time still ends the search', { timeout: 5_000 }, async () => {
  const page = Array.from({ length: 500 }, (_, i) => ({ id: `1555${String(i).padStart(7, '0')}@c.us`, name: `Test ${i}`, pushname: '' }))
  const s = ownerDesk({ answers: { '/api/contacts/all': page } })
  assert.equal((await s.desk.find('test 7')).kind, 'one')
})
