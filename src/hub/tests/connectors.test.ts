import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SQSClient } from '@aws-sdk/client-sqs'
import { SESv2Client } from '@aws-sdk/client-sesv2'
import type { Task } from '../../core/task.ts'
import { startConnectors } from '../connectors.ts'
import { openLedgers } from '../../runtime/ledger.ts'
import { openStore } from '../../runtime/store.ts'

type Options = Parameters<typeof startConnectors>[0]

test('with no connector set up, every connector stays off, and replay reaches only slack and hooks', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-conn-'))
  const store = openStore(':memory:')
  const slackReplay = async () => 'slack'
  const slack = { ids: { botDm: 'DTEST1' }, replay: slackReplay, nameOf: async () => 'x', ownerName: 'Owner', notifyOwner: async () => true } as unknown as Options['slack']
  const d = { lastStartError: () => undefined, end: () => {}, hasFreeSlot: () => true } as unknown as Options['d']
  const said: string[] = []
  const c = startConnectors({ secrets: {} as Options['secrets'], conn: {}, store, slack, bot: {} as Options['bot'], ping: async () => true, say: async t => { said.push(t); return true },
    ownerAnswer: () => {}, NAME: 'Kage', CODE: dir, DIR: dir, d, inbox: { take: () => true, handled: () => {}, failed: () => {}, has: () => false }, emails: [],
    deliver: () => 'sent', placeOf: k => k, failed: () => {}, schedules: { add: () => {}, remove: () => {}, wake: () => {} } as unknown as Options['schedules'],
    event: () => {}, ledgers: openLedgers(dir), tripwires: {}, posted: () => {}, cardOpen: () => false, off: () => false, appChat: () => ({ key: 'mac:x' }) })
  assert.deepEqual([c.github, c.meeting, c.email, c.voice, c.siri, c.whatsapp, c.sms], [undefined, undefined, undefined, undefined, undefined, undefined, undefined])
  assert.equal(c.replayOf('slack'), slackReplay)
  assert.equal(c.replayOf('hook'), c.jobs.replay)
  for (const name of ['github', 'meeting', 'whatsapp', 'sms', 'email', 'voice']) assert.equal(c.replayOf(name), undefined, name)
  c.replies.voice('voice:1', 'hi')
  c.replies.sms('sms:1', 'hi')
  assert.deepEqual(said, [])
})

test('a Siri ask opens its own DM thread under a Kage post, runs the words as the owner in it, and speaks that thread\'s answer', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-conn-'))
  const heads: { channel: string; text: string }[] = []
  const said: { text: string; at?: { channel: string; thread_ts: string; kind: string } }[] = []
  const posted: { cells: string[]; kind: string }[] = []
  const carded = new Set<string>()
  const slack = { ids: { botDm: 'DTEST1' }, replay: async () => '', nameOf: async () => 'x', ownerName: 'Owner', notifyOwner: async () => true,
    say: async (text: string, at?: { channel: string; thread_ts: string; kind: string }) => { said.push({ text, at }); return { channel: 'DTEST1', ts: '200.1' } } } as unknown as Options['slack']
  const bot = { chat: { postMessage: async (m: { channel: string; text: string }) => { heads.push(m); return { ts: '100.1' } } } } as unknown as Options['bot']
  const d = { lastStartError: () => undefined, end: () => {}, hasFreeSlot: () => true, status: () => ({ live: [] }) } as unknown as Options['d']
  const c = startConnectors({ secrets: { siriToken: 'siri-tok-1234567890' } as Options['secrets'], conn: { siri: { port: 0, waitSeconds: 5 } }, store: openStore(':memory:'), slack, bot, ping: async () => true, say: async () => true,
    ownerAnswer: () => {}, NAME: 'Kage', CODE: dir, DIR: dir, d, inbox: { take: () => true, handled: () => {}, failed: () => {}, has: () => false }, emails: [],
    deliver: () => 'sent', placeOf: k => k, failed: () => {}, schedules: { add: () => {}, remove: () => {}, wake: () => {} } as unknown as Options['schedules'],
    event: () => {}, ledgers: openLedgers(dir), tripwires: {}, posted: (cells, kind) => posted.push({ cells, kind }), cardOpen: key => carded.has(key), off: () => false, appChat: () => ({ key: 'mac:x' }) })
  try {
    const port = await c.siri!.listening
    const pending = fetch(`http://127.0.0.1:${port}/ask`, { method: 'POST', headers: { Authorization: 'Bearer siri-tok-1234567890' }, body: JSON.stringify({ text: 'is the build green' }) }).then(r => r.json())
    for (let i = 0; i < 200 && !said.length; i++) await new Promise(r => setTimeout(r, 10))
    assert.deepEqual(heads.map(h => h.channel), ['DTEST1'])
    assert.match(heads[0]!.text, /is the build green/)
    assert.deepEqual(posted, [{ cells: ['DTEST1', '100.1', 'bot', 'DTEST1:100.1'], kind: 'notice:siri' }])
    assert.deepEqual(said[0]!.at, { channel: 'DTEST1', thread_ts: '100.1', kind: 'dm' })
    assert.match(said[0]!.text, /From Siri, heard, not typed: is the build green/)
    c.siri!.ended('DTEST1:100.1', () => [{ text: 'Yes, main is green.' }])
    assert.deepEqual(await pending, { state: 'answered', say: 'Yes, main is green.' })
    carded.add('DTEST1:100.1')
    const card = fetch(`http://127.0.0.1:${port}/ask`, { method: 'POST', headers: { Authorization: 'Bearer siri-tok-1234567890' }, body: JSON.stringify({ text: 'deploy it' }) }).then(r => r.json())
    for (let i = 0; i < 200 && said.length < 2; i++) await new Promise(r => setTimeout(r, 10))
    c.siri!.ended('DTEST1:100.1', () => [])
    assert.equal((await card).state, 'approval')
  } finally { await c.siri!.close() }
})

test('an answer to a call that is over reaches the owner instead of vanishing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-conn-')), said: string[] = []
  const slack = { ids: { botDm: 'DTEST1' }, replay: async () => '', nameOf: async () => 'x', ownerName: 'Owner', notifyOwner: async () => true } as unknown as Options['slack']
  const c = startConnectors({ secrets: { voiceToken: 'tok-test-1234567890' } as Options['secrets'], conn: { voice: { port: 0 } }, store: openStore(':memory:'), slack, bot: {} as Options['bot'], ping: async () => true, say: async t => { said.push(t); return true },
    ownerAnswer: () => {}, NAME: 'Kage', CODE: dir, DIR: dir, d: { lastStartError: () => undefined, end: () => {}, hasFreeSlot: () => true } as unknown as Options['d'], inbox: { take: () => true, handled: () => {}, failed: () => {}, has: () => false }, emails: [],
    deliver: () => 'sent', placeOf: k => k, failed: () => {}, schedules: { add: () => {}, remove: () => {}, wake: () => {} } as unknown as Options['schedules'],
    event: () => {}, ledgers: openLedgers(dir), tripwires: {}, posted: () => {}, cardOpen: () => false, off: () => false, appChat: () => ({ key: 'mac:x' }) })
  try {
    c.replies.voice('voice:gone', 'The order ships Monday.')
    assert.deepEqual(said, ['A call ended before I could say this:\nThe order ships Monday.'])
  } finally { await c.voice?.close() }
})

test('a mail reply that could not go out names the mail to the owner, and a Slack thread keeps its own name', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-conn-')), said: string[] = []
  t.mock.method(SQSClient.prototype, 'send', () => new Promise(() => {}))
  t.mock.method(SESv2Client.prototype, 'send', async () => { throw new Error('SES is down') })
  const store = openStore(':memory:'), key = 'mail:<m1@example.com>'
  store.save('mail-threads', { [key]: { mail: { from: 'owner@example.com', to: ['kage@example.com'], cc: [], references: [], messageId: '<m1@example.com>', subject: 'The report', text: '', dkim: [], verdicts: {} } } })
  const slack = { ids: { botDm: 'DTEST1' }, replay: async () => '', nameOf: async () => 'x', ownerName: 'Owner', notifyOwner: async () => true } as unknown as Options['slack']
  const d = { lastStartError: () => undefined, end: () => {}, hasFreeSlot: () => true } as unknown as Options['d']
  const c = startConnectors({ secrets: { aws: { accessKeyId: 'test', secretAccessKey: 'test' } } as Options['secrets'], conn: { email: { queue: 'https://sqs.test.invalid/q', address: 'kage@example.com', ownerEmail: 'owner@example.com' } }, store, slack, bot: {} as Options['bot'], ping: async () => true, say: async x => { said.push(x); return true },
    ownerAnswer: () => {}, NAME: 'Kage', CODE: dir, DIR: dir, d, inbox: { take: () => true, handled: () => {}, failed: () => {}, has: () => false }, emails: [],
    deliver: () => 'sent', placeOf: () => 'email thread 5b56cce2', failed: () => {}, schedules: { add: () => {}, remove: () => {}, wake: () => {} } as unknown as Options['schedules'],
    event: () => {}, ledgers: openLedgers(dir), tripwires: {}, posted: () => {}, cardOpen: () => false, off: () => false, appChat: () => ({ key: 'mac:x' }) })
  c.replies.mail(key, 'hi')
  for (let i = 0; i < 100 && !said.length; i++) await new Promise(r => setTimeout(r, 10))
  assert.match(said[0]!, /the email "The report" from owner@example\.com: .*SES is down/)
  const task = { meta: { channel: 'email', thread_ts: key, place: 'email thread 5b56cce2', permalink: '' } } as Task
  assert.equal(c.whereOf(task), 'the email "The report" from owner@example.com')
  assert.equal(c.whereOf({ ...task, meta: { ...task.meta, channel: 'C0TEST1', place: '#ops' } }), '#ops')
})

test('a WhatsApp session can take its own chat over, only while the hub hears no end of its task, and a bad end gives the chat back', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-conn-')), told: string[] = [], tasks: Task[] = [], FRIEND = '15550000002@c.us', port = 29500 + Math.floor(Math.random() * 2000)
  t.mock.method(globalThis, 'fetch', async () => Response.json([]))
  const slack = { ids: { botDm: 'DTEST1' }, replay: async () => '', nameOf: async () => 'x', ownerName: 'Owner', notifyOwner: async (x: string) => { told.push(x); return true } } as unknown as Options['slack']
  const d = { lastStartError: () => undefined, end: () => {}, hasFreeSlot: () => true } as unknown as Options['d']
  const c = startConnectors({ secrets: { waha: { WAHA_API_KEY: 'test-key', WHATSAPP_HOOK_HMAC_KEY: 'test-hmac' } } as unknown as Options['secrets'], conn: { whatsapp: { wahaUrl: 'http://waha.test.invalid', hookPort: port } }, store: openStore(':memory:'), slack, bot: {} as Options['bot'], ping: async () => true, say: async () => true,
    ownerAnswer: () => {}, NAME: 'kage', CODE: dir, DIR: dir, d, inbox: { take: () => true, handled: () => {}, failed: () => {}, has: () => false }, emails: [],
    deliver: (_c, task) => { tasks.push(task); return 'sent' }, placeOf: k => k, failed: () => {}, schedules: { add: () => {}, remove: () => {}, wake: () => {} } as unknown as Options['schedules'],
    event: () => {}, ledgers: openLedgers(dir), tripwires: {}, posted: () => {}, cardOpen: () => false, off: () => false, appChat: () => ({ key: 'mac:x' }) })
  t.after(() => c.whatsapp!.close())
  const tag = async (body: string) => {
    const event = JSON.stringify({ event: 'message.any', payload: { id: `m${tasks.length}`, from: FRIEND, fromMe: true, body, timestamp: Math.floor(Date.now() / 1000) } }), before = tasks.length
    const post = () => new Promise<boolean>(done => request({ host: '127.0.0.1', port, path: '/waha', method: 'POST', headers: { 'x-webhook-hmac': createHmac('sha512', 'test-hmac').update(event).digest('hex') } }, r => { r.resume(); r.on('end', () => done(true)) }).on('error', () => done(false)).end(event))
    for (let i = 0; !(await post()) && i < 50; i++) await new Promise(r => setTimeout(r, 20))
    for (let i = 0; tasks.length === before && i < 100; i++) await new Promise(r => setTimeout(r, 10))
    return tasks.at(-1)!
  }
  assert.equal(c.waChat('C0TEST1:5.5'), undefined)
  const desk = c.waChat(`wa:${FRIEND}`)!, first = await tag('@kage take care of this one')
  c.taskOver({ ...first, meta: { ...first.meta, channel: 'C0TEST1' } }, true)
  assert.equal((await desk.takeOver()).isError, undefined)
  assert.equal(desk.stop().isError, undefined)
  c.taskOver(await tag('@kage take care of it again'), true)
  assert.equal((await desk.takeOver()).isError, true)
  const third = await tag('@kage take care of it once more')
  await desk.takeOver()
  c.taskOver(third, false)
  assert.match(told.at(-1)!, /I stopped answering in .*did not finish/)
  assert.equal(desk.stop().isError, true)
  const fourth = await tag('@kage tell him friday works'), fifth = await tag('@kage and that I bring the car')
  const reasonFor = async (read?: Task[]) => {
    const before = told.length
    c.replies.wa(`wa:${FRIEND}`, `the key is ${'AKIA' + 'IOSFODNN7EXAMPLE'}`, read)
    for (let i = 0; told.length === before && i < 100; i++) await new Promise(r => setTimeout(r, 10))
    return told.at(-1)!
  }
  assert.match(await reasonFor([fourth]), /Held .*you wrote there/)
  assert.match(await reasonFor([fourth, fifth]), /Held .*key or secret/)
  assert.match(await reasonFor(undefined), /Held .*key or secret/)
  assert.match(await reasonFor([]), /Held .*you wrote there/)
})
