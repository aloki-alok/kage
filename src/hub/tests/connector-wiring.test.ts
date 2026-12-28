import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Conversation } from '../../core/conversations.ts'
import type { Task } from '../../core/task.ts'
import { openLedgers } from '../../runtime/ledger.ts'
import { openStore } from '../../runtime/store.ts'
import { freePort } from '../../runtime/tests/phone-door-setup.ts'
import { startConnectors } from '../connectors.ts'
import { replayMissed } from '../startup.ts'

type Options = Parameters<typeof startConnectors>[0]

const GITHUB_KEY = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }).toString()

async function hub(t: TestContext, conn: Options['conn'], secrets: unknown) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-wiring-'))
  const store = openStore(':memory:')
  const said: string[] = [], delivered: { c: Conversation; task: Task }[] = [], sent: { url: string; method: string }[] = []
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    sent.push({ url, method: init?.method ?? 'GET' })
    if (url.includes('/access_tokens')) return Response.json({ token: 'installation-token', expires_at: '2999-01-01T00:00:00Z' })
    if (url.includes('/app/installations')) return Response.json([{ id: 41, account: { login: 'me' } }])
    if (url.includes('api.twilio.com')) return Response.json({ sid: 'SM0001', status: 'queued' })
    return Response.json([])
  })
  let posted = 100
  const slack = { ids: { botDm: 'DTEST1' }, replay: async () => 'first', nameOf: async () => 'x', ownerName: 'Owner', notifyOwner: async () => true } as unknown as Options['slack']
  const bot = { chat: { postMessage: async () => ({ ok: true, ts: `${posted++}.1` }) } } as unknown as Options['bot']
  const d = { lastStartError: () => undefined, end: () => {}, hasFreeSlot: () => true } as unknown as Options['d']
  const c = startConnectors({ secrets: secrets as Options['secrets'], conn, store, slack, bot, ping: async () => true, say: async x => { said.push(x); return true },
    ownerAnswer: () => {}, NAME: 'kage', CODE: dir, DIR: dir, d, inbox: { take: (s, k, p) => store.take(s, k, p, Date.now()), handled: s => store.handled(s), failed: () => {}, has: s => store.has(s) }, emails: [],
    deliver: (conversation, task) => { delivered.push({ c: conversation, task }); return 'sent' }, placeOf: k => k, failed: () => {}, schedules: { add: () => {}, remove: () => {}, wake: () => {} } as unknown as Options['schedules'],
    event: () => {}, ledgers: openLedgers(dir), tripwires: {}, posted: () => {}, cardOpen: () => false, off: () => false, appChat: () => ({ key: 'mac:x' }) })
  t.after(() => { c.github?.close(); c.meeting?.close(); c.sms?.connector.close(); c.whatsapp?.close(); c.jobs.close(); return c.voice?.close() })
  const heardBeforeRestart = async (connector: string, source: string, payload: unknown) => {
    store.take(source, connector, JSON.stringify(payload), Date.now())
    replayMissed(store, c.replayOf, Date.now())
    for (let i = 0; i < 300 && store.unhandled(0).length; i++) await new Promise(r => setTimeout(r, 10))
    assert.deepEqual(store.unhandled(0), [], `${connector} row is settled`)
  }
  return { c, slack, said, delivered, sent, heardBeforeRestart }
}

const until = async (done: () => unknown) => { for (let i = 0; i < 300 && !done(); i++) await new Promise(r => setTimeout(r, 10)) }
const taskIn = (channel: string, thread_ts: string, place: string) => ({ meta: { channel, thread_ts, place, permalink: '' } }) as Task

const tag = { type: 'issue_comment', body: JSON.stringify({ action: 'created', repository: { full_name: 'acme/app' }, installation: { id: 41 }, sender: { login: 'me', id: 1 }, issue: { number: 12, title: 'Faster calls', html_url: 'https://gh/pr' }, comment: { body: '@kage-me look', user: { login: 'me', id: 1 }, html_url: 'https://gh/r', author_association: 'OWNER' } }) }
const githubConn = async () => ({ github: { app: { id: 1, slug: 'kage-me' }, login: 'me', userId: 1, port: await freePort() } }) as Options['conn']

test('GitHub on: a tag heard before a restart is replayed, and both GitHub replies comment', async t => {
  const h = await hub(t, await githubConn(), { githubSecret: 'whsec', githubAppKey: GITHUB_KEY })
  assert.equal(h.c.replayOf('github'), h.c.github!.replay)
  await h.heardBeforeRestart('github', 'github:d1', tag)
  assert.deepEqual(h.delivered.map(x => [x.c.connector, x.c.thread, x.task.meta.place]), [['slack', '100.1', 'GitHub acme/app#12']])
  h.c.replies.gh('gh:acme/app/12', 'done')
  await until(() => h.said.length)
  assert.match(h.said[0]!, /acme\/app#12/)
  h.c.replies.ghtag('DTEST1:100.1', 'fixed')
  const comment = () => h.sent.find(r => r.method === 'POST' && r.url.endsWith('/repos/acme/app/issues/12/comments'))
  await until(comment)
  assert.ok(comment())
})

test('GitHub off: its stored tag is dropped on restart, and its replies do nothing', async t => {
  const h = await hub(t, await githubConn(), {})
  assert.equal(h.c.github, undefined)
  assert.equal(h.c.replayOf('github'), undefined)
  await h.heardBeforeRestart('github', 'github:d1', tag)
  h.c.replies.gh('gh:acme/app/12', 'done')
  h.c.replies.ghtag('DTEST1:100.1', 'fixed')
  assert.deepEqual([h.delivered, h.said, h.sent], [[], [], []])
})

const transcript = { title: 'Standup', segments: [{ speaker: 'Asha', text: 'we ship on friday' }] }
const meetKey = 'voice:meet-abc-defg-hij'

test('meetings on: a transcript heard before a restart is replayed, and a Meet answer goes to the bot, not the voice call', async t => {
  const h = await hub(t, { meeting: { port: await freePort() }, voice: { port: await freePort() } }, { meetingToken: 'meet-token', voiceToken: 'voice-token' })
  assert.equal(h.c.replayOf('meeting'), h.c.meeting!.replay)
  await h.heardBeforeRestart('meeting', 'meeting:abc', transcript)
  assert.deepEqual(h.delivered.map(x => [x.c.connector, x.c.thread, x.task.meta.place]), [['slack', '100.1', 'Meeting Standup']])
  h.c.replies.voice(meetKey, 'yes')
  assert.deepEqual(h.said, [])
  h.c.replies.voice('voice:gone', 'late')
  assert.deepEqual(h.said, ['A call ended before I could say this:\nlate'])
})

test('meetings off: the stored transcript is dropped on restart, and a Meet answer falls to voice', async t => {
  const h = await hub(t, { voice: { port: await freePort() } }, { voiceToken: 'voice-token' })
  assert.equal(h.c.meeting, undefined)
  assert.equal(h.c.replayOf('meeting'), undefined)
  await h.heardBeforeRestart('meeting', 'meeting:abc', transcript)
  h.c.replies.voice(meetKey, 'yes')
  assert.deepEqual([h.delivered, h.said], [[], ['A call ended before I could say this:\nyes']])
})

const text = { kind: 'inbound', id: 'SM9', from: '+15550000002', to: '+15550000001', text: 'is it ready' }
const smsConn = async (on: boolean) => ({ sms: { on, provider: 'twilio', from: '+15550000001', publicUrl: 'https://kage.test.invalid/sms', accountSid: 'AC-test', port: await freePort() } }) as Options['conn']

test('SMS on: a text heard before a restart is replayed, and the reply goes to that number', async t => {
  const h = await hub(t, await smsConn(true), { twilioAuthToken: 'twilio-token' })
  assert.equal(h.c.replayOf('sms'), h.c.sms!.connector.replay)
  await h.heardBeforeRestart('sms', 'sms:SM9', text)
  assert.deepEqual(h.delivered.map(x => [x.c.connector, x.c.chat, x.task.meta.place]), [['sms', '1', 'SMS contact 1']])
  h.c.replies.sms('sms:1', 'yes')
  await until(() => h.sent.length)
  assert.match(h.sent[0]!.url, /api\.twilio\.com/)
  h.c.replies.sms('sms:99', 'yes')
  await until(() => h.said.length)
  assert.match(h.said[0]!, /SMS contact 99/)
})

test('SMS off: the stored text is dropped on restart, and a reply goes nowhere', async t => {
  const h = await hub(t, await smsConn(false), { twilioAuthToken: 'twilio-token' })
  assert.equal(h.c.sms, undefined)
  assert.equal(h.c.replayOf('sms'), undefined)
  await h.heardBeforeRestart('sms', 'sms:SM9', text)
  h.c.replies.sms('sms:1', 'yes')
  assert.deepEqual([h.delivered, h.said, h.sent], [[], [], []])
})

const tagged = { id: 'w1', from: '15550000002@c.us', fromMe: true, body: '@kage take this one' }

test('WhatsApp on: a message heard before a restart is replayed into its chat, which names its own place', async t => {
  const h = await hub(t, { whatsapp: { wahaUrl: 'http://waha.test.invalid', hookPort: await freePort() } }, { waha: { WAHA_API_KEY: 'test-key', WHATSAPP_HOOK_HMAC_KEY: 'test-hmac' } })
  assert.equal(h.c.replayOf('whatsapp'), h.c.whatsapp!.replay)
  await h.heardBeforeRestart('whatsapp', 'wa:w1', { ...tagged, timestamp: Math.floor(Date.now() / 1000) })
  assert.deepEqual(h.delivered.map(x => x.task.meta.channel), ['whatsapp'])
  const chat = h.delivered[0]!.task.meta.thread_ts
  assert.equal(h.c.whereOf(taskIn('whatsapp', chat, 'raw place')), h.c.whatsapp!.chatWords(chat))
  assert.notEqual(h.c.whatsapp!.chatWords(chat), 'raw place')
  assert.ok(h.c.waChat(`wa:${chat}`))
})

test('WhatsApp and email off: a task keeps its own place, no chat can be taken over, and replies do nothing', async t => {
  const h = await hub(t, {}, {})
  for (const channel of ['whatsapp', 'email', 'C0TEST1']) assert.equal(h.c.whereOf(taskIn(channel, 'x', 'raw place')), 'raw place', channel)
  assert.equal(h.c.waChat('wa:15550000002@c.us'), undefined)
  h.c.taskOver(taskIn('whatsapp', 'x', 'raw place'), false)
  h.c.replies.wa('wa:15550000002@c.us', 'hi')
  h.c.replies.mail('mail:<m1@example.com>', 'hi')
  await h.heardBeforeRestart('whatsapp', 'wa:w1', tagged)
  assert.deepEqual([h.delivered, h.said], [[], []])
})

test('after a restart a Slack message replays through the connector Slack has now, and a job hook that is off tells the owner', async t => {
  const h = await hub(t, {}, {})
  const heard: string[] = []
  Object.assign(h.slack, { replay: async (source: string) => { heard.push(source) } })
  await h.c.replayOf('slack')!('C0TEST1:1.1', '{}')
  assert.deepEqual(heard, ['C0TEST1:1.1'])
  assert.equal(h.c.replayOf('hook'), h.c.jobs.replay)
  await h.heardBeforeRestart('hook', 'hook:j1:1', { job: 'j1' })
  assert.match(h.said[0]!, /j1/)
})
