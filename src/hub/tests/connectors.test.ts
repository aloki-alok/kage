import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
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
  const c = startConnectors({ hearsTaskEnds: true, secrets: {} as Options['secrets'], conn: {}, store, slack, bot: {} as Options['bot'], ping: async () => true, say: async t => { said.push(t); return true },
    ownerAnswer: () => {}, NAME: 'Kage', CODE: dir, DIR: dir, d, inbox: { take: () => true, handled: () => {}, has: () => false }, emails: [],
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
  const c = startConnectors({ hearsTaskEnds: true, secrets: { siriToken: 'siri-tok-1234567890' } as Options['secrets'], conn: { siri: { port: 0, waitSeconds: 5 } }, store: openStore(':memory:'), slack, bot, ping: async () => true, say: async () => true,
    ownerAnswer: () => {}, NAME: 'Kage', CODE: dir, DIR: dir, d, inbox: { take: () => true, handled: () => {}, has: () => false }, emails: [],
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
  const c = startConnectors({ hearsTaskEnds: true, secrets: { voiceToken: 'tok-test-1234567890' } as Options['secrets'], conn: { voice: { port: 0 } }, store: openStore(':memory:'), slack, bot: {} as Options['bot'], ping: async () => true, say: async t => { said.push(t); return true },
    ownerAnswer: () => {}, NAME: 'Kage', CODE: dir, DIR: dir, d: { lastStartError: () => undefined, end: () => {}, hasFreeSlot: () => true } as unknown as Options['d'], inbox: { take: () => true, handled: () => {}, has: () => false }, emails: [],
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
  const c = startConnectors({ hearsTaskEnds: true, secrets: { aws: { accessKeyId: 'test', secretAccessKey: 'test' } } as Options['secrets'], conn: { email: { queue: 'https://sqs.test.invalid/q', address: 'kage@example.com', ownerEmail: 'owner@example.com' } }, store, slack, bot: {} as Options['bot'], ping: async () => true, say: async x => { said.push(x); return true },
    ownerAnswer: () => {}, NAME: 'Kage', CODE: dir, DIR: dir, d, inbox: { take: () => true, handled: () => {}, has: () => false }, emails: [],
    deliver: () => 'sent', placeOf: () => 'email thread 5b56cce2', failed: () => {}, schedules: { add: () => {}, remove: () => {}, wake: () => {} } as unknown as Options['schedules'],
    event: () => {}, ledgers: openLedgers(dir), tripwires: {}, posted: () => {}, cardOpen: () => false, off: () => false, appChat: () => ({ key: 'mac:x' }) })
  c.replies.mail(key, 'hi')
  for (let i = 0; i < 100 && !said.length; i++) await new Promise(r => setTimeout(r, 10))
  assert.match(said[0]!, /the email "The report" from owner@example\.com: .*SES is down/)
  const task = { meta: { channel: 'email', thread_ts: key, place: 'email thread 5b56cce2', permalink: '' } } as Task
  assert.equal(c.whereOf(task), 'the email "The report" from owner@example.com')
  assert.equal(c.whereOf({ ...task, meta: { ...task.meta, channel: 'C0TEST1', place: '#ops' } }), '#ops')
})
