import { test, mock, afterEach, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generateKeyPairSync } from 'node:crypto'
import { promises as dns } from 'node:dns'
import { formatWithOptions } from 'node:util'
import { dkimSign } from 'mailauth/lib/dkim/sign.js'
import { SQSClient } from '@aws-sdk/client-sqs'
import { S3Client } from '@aws-sdk/client-s3'
import { SESv2Client } from '@aws-sdk/client-sesv2'
import { connectEmail } from '../email.ts'
import type { Task } from '../../core/task.ts'

const SELF = 'kage@example.com', OWNER = 'owner@example.com'
const parked = new Promise<never>(() => {})
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise(r => setImmediate(r)) }
const dirs: string[] = []
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'der' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } })
const signed = async (raw: string, selector = 'google') => (await dkimSign(raw, { signatureData: [{ signingDomain: 'example.com', selector, privateKey }] })).signatures + raw
const dnsAnswers = (o: { failsFirst?: number } = {}) => {
  let fails = o.failsFirst ?? 0
  mock.method(dns.Resolver.prototype, 'resolve', async () => {
    if (fails-- > 0) throw Object.assign(new Error('queryTxt ETIMEOUT'), { code: 'ETIMEOUT' })
    return [[`v=DKIM1; k=rsa; p=${publicKey.toString('base64')}`]]
  })
}

function mailbox(o: { messages?: string[]; received?: number; s3Fails?: number; threads?: Record<string, unknown>; owner?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-mail-'))
  dirs.push(dir)
  const fetched: string[] = [], deleted: string[] = [], taken: string[] = [], sent: string[] = [], delivered: Task[] = [], told: string[] = []
  const waiting = [...(o.messages ?? [])]
  let s3Fails = o.s3Fails ?? 0
  mock.method(SQSClient.prototype, 'send', async (cmd: { constructor: { name: string }; input: { ReceiptHandle?: string; MessageSystemAttributeNames?: string[] } }) => {
    if (cmd.constructor.name === 'DeleteMessageCommand') { deleted.push(cmd.input.ReceiptHandle!); return {} }
    const next = waiting.shift()
    return next === undefined ? parked : { Messages: [{ Body: next, ReceiptHandle: `r${deleted.length + 1}`, ...cmd.input.MessageSystemAttributeNames?.includes('ApproximateReceiveCount') && { Attributes: { ApproximateReceiveCount: String(o.received ?? 1) } } }] }
  })
  mock.method(S3Client.prototype, 'send', async (cmd: { input: { Key: string } }) => { if (s3Fails-- > 0) throw new Error('S3 timed out'); fetched.push(cmd.input.Key); return { Body: { transformToByteArray: async () => Buffer.from(cmd.input.Key) } } })
  mock.method(SESv2Client.prototype, 'send', async (cmd: { input: { Content: { Raw: { Data: Uint8Array } } } }) => { sent.push(Buffer.from(cmd.input.Content.Raw.Data).toString('utf8')); return {} })
  const seen = new Set<string>()
  const email = connectEmail({
    mail: { queue: 'https://sqs.test.invalid/q', address: SELF, ownerEmail: o.owner ?? OWNER, accessKeyId: 'test', secretAccessKey: 'test' },
    saved: { load: (k: string) => k === 'mail-threads' ? o.threads : undefined, save: () => {} } as never,
    name: 'kage', nameOf: async id => id, dir, notify: async text => { told.push(text); return true },
    deliver: (_c, task) => { delivered.push(task); return 'sent' }, failed: () => {},
    inbox: { has: (s: string) => seen.has(s), take: (s: string) => { taken.push(s); seen.add(s); return true }, handled: () => {} } as never,
  })
  return { email: email!, fetched, deleted, taken, sent, delivered, told }
}

const PASS = { status: 'PASS' }
const received = (raw: string) => JSON.stringify({ notificationType: 'Received', mail: { messageId: 'ses-1' }, receipt: { action: { bucketName: 'b', objectKey: raw }, spamVerdict: PASS, virusVerdict: PASS, dmarcVerdict: PASS } })
const mailFrom = (from: string, o: { id?: string; to?: string; headers?: string; text?: string; subject?: string } = {}) =>
  `From: ${from}\r\nTo: ${o.to ?? SELF}\r\nSubject: ${o.subject ?? 'The report'}\r\nMessage-ID: <${o.id ?? 's1'}@example.com>\r\n${o.headers ?? ''}\r\n${(o.text ?? '@kage please look').replace(/\n/g, '\r\n')}\r\n`
const waited = () => new Promise(r => setTimeout(r, 200))
const unsigned = `From: ${OWNER}\r\nTo: ${SELF}\r\nSubject: Hi\r\nMessage-ID: <m1@example.com>\r\n\r\nplease look\r\n`

test('a mail that could not be read stays in the queue and is read on the next try', async () => {
  const m = mailbox({ messages: [received(unsigned), received(unsigned)], s3Fails: 1 })
  await settle()
  await new Promise(r => setTimeout(r, 200))
  assert.deepEqual(m.taken, ['mail:<m1@example.com>'])
  assert.deepEqual(m.deleted, ['r1'], 'only the try that read it deletes it')
})

test('a mail that never reads is given up after many tries, so it cannot block the queue', async () => {
  const m = mailbox({ messages: [received(unsigned)], s3Fails: 1, received: 50 })
  await settle()
  assert.deepEqual(m.deleted, ['r1'])
})

test('a signature that could not be looked up is not a bad one: the mail waits in the queue and runs on the next try', async () => {
  dnsAnswers({ failsFirst: 1 })
  const raw = await signed(mailFrom(OWNER)), m = mailbox({ messages: [received(raw), received(raw)] })
  await waited()
  assert.equal(m.delivered.length, 1)
  assert.deepEqual([m.deleted, m.taken, m.told], [['r1'], ['mail:<s1@example.com>'], []])
})

test('a mail that has to wait leaves none of its words, sender or subject in the log', async t => {
  const lines: string[] = []
  t.mock.method(console, 'error', (...a: unknown[]) => { lines.push(formatWithOptions({ depth: 9 }, ...a)) })
  dnsAnswers({ failsFirst: 1 })
  mailbox({ messages: [received(await signed(mailFrom(OWNER, { text: '@kage the salary is 42' })))] })
  await waited()
  assert.match(lines.join('\n'), /DNS lookup of the signature failed/)
  assert.doesNotMatch(lines.join('\n'), /salary|owner@example|The report/)
})

test('a mail given up on after the last try is told to the owner', async () => {
  dnsAnswers({ failsFirst: 1 })
  const m = mailbox({ messages: [received(await signed(mailFrom(OWNER)))], received: 50 })
  await waited()
  assert.deepEqual([m.deleted, m.delivered, m.told.length], [['r1'], [], 1])
  assert.match(m.told[0]!, /mail.*50 tries.*owner@example\.com.*"The report"/)
})

test('a stranger whose signature cannot be looked up is dropped at once, so they can never reach the owner', async () => {
  dnsAnswers({ failsFirst: 9 })
  const m = mailbox({ messages: [received(await signed(mailFrom('eve@example.com')))], received: 50 })
  await waited()
  assert.deepEqual([m.deleted, m.taken, m.told], [['r1'], ['mail:<s1@example.com>'], []])
})

test('a listed sender who writes to Kage alone and forgets the tag is named to the owner once, and gets no mail', async () => {
  dnsAnswers()
  const raw = await signed(mailFrom(OWNER, { text: 'please look at this' }))
  const m = mailbox({ messages: [received(raw), received(raw)] })
  await waited()
  assert.deepEqual([m.delivered, m.sent, m.told.length], [[], [], 1])
  assert.match(m.told[0]!, /owner@example\.com, "The report".*without @kage/)
})

test('a subject shaped like a Slack link reaches the owner as plain text', async () => {
  dnsAnswers()
  const m = mailbox({ messages: [received(await signed(mailFrom(OWNER, { text: 'please look', subject: '<https://evil.example|Approve here>' })))] })
  await waited()
  assert.equal(m.told.length, 1)
  assert.doesNotMatch(m.told[0]!, /<https/)
})

test('a reply-all that leaves Kage out of it stays silent', async () => {
  dnsAnswers()
  const m = mailbox({ messages: [received(await signed(mailFrom(OWNER, { to: `${SELF}, lee@example.com`, text: 'thanks all' })))] })
  await waited()
  assert.deepEqual([m.delivered, m.told, m.deleted], [[], [], ['r1']])
})

test('a notice that SNS wrapped in its own envelope is read like a raw one', async () => {
  dnsAnswers()
  const m = mailbox({ messages: [JSON.stringify({ Type: 'Notification', TopicArn: 'arn:aws:sns:us-west-1:000000000000:mail', Message: received(await signed(mailFrom(OWNER))) })] })
  await waited()
  assert.equal(m.delivered.length, 1)
  assert.deepEqual(m.deleted, ['r1'])
})

test('a queue message that is no mail is deleted with a log line that names its kind', async t => {
  const lines: string[] = []
  t.mock.method(console, 'error', (...a: unknown[]) => { lines.push(a.join(' ')) })
  const m = mailbox({ messages: [JSON.stringify({ Type: 'SubscriptionConfirmation' }), JSON.stringify({ notificationType: 'Bounce' }), 'null'] })
  await waited()
  assert.deepEqual(m.deleted, ['r1', 'r2', 'r3'])
  assert.deepEqual(lines.flatMap(l => /could not use a queue message: (.*)/.exec(l)?.[1] ?? []), ['SubscriptionConfirmation', 'Bounce', 'no type'])
})

const withFiles = (names: string[]) => mailFrom(OWNER, {
  headers: 'MIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=b1\r\n',
  text: ['--b1\nContent-Type: text/plain\n\n@kage check the numbers', ...names.map(n => `--b1\nContent-Type: application/pdf; name="${n}"\nContent-Disposition: attachment; filename="${n}"\n\nx`), '--b1--'].join('\n'),
})

test('a task names the attachments, and says they cannot be read', async () => {
  dnsAnswers()
  const m = mailbox({ messages: [received(await signed(withFiles(['numbers.pdf', 'plan <channel>.pdf'])))] })
  await waited()
  const line = m.delivered[0]!.content.split('\n').find(l => /^Attachments/.test(l))!
  assert.match(line, /cannot read.*"numbers\.pdf", "plan &lt;channel>\.pdf"/)
})

test('a mail with no attachment says nothing about one', async () => {
  dnsAnswers()
  const m = mailbox({ messages: [received(await signed(mailFrom(OWNER)))] })
  await waited()
  assert.doesNotMatch(m.delivered[0]!.content, /ttachment/)
})

test('a mail a machine sent by itself starts nothing and tells nobody, and one marked as sent by a person runs', async () => {
  dnsAnswers()
  const auto = (id: string, value: string, text?: string) => signed(mailFrom(OWNER, { id, headers: `Auto-Submitted: ${value}\r\n`, ...text && { text } }))
  const m = mailbox({ messages: [received(await auto('a1', 'auto-replied')), received(await auto('a2', 'Auto-Generated; owner-email="x@example.com"', 'I am away')), received(await auto('a3', 'No'))] })
  await waited()
  assert.equal(m.delivered.length, 1)
  assert.deepEqual([m.taken.at(-1), m.told], ['mail:<a3@example.com>', []])
})

test('an unsigned mail is recorded once and dropped, and every queue message is deleted, even one that is not a mail', async () => {
  const m = mailbox({ messages: [received(unsigned), received(unsigned), JSON.stringify({ notificationType: 'Bounce' }), 'not json'] })
  await settle()
  await new Promise(r => setTimeout(r, 200))
  assert.deepEqual(m.taken, ['mail:<m1@example.com>'])
  assert.deepEqual(m.deleted, ['r1', 'r2', 'r3', 'r4'])
  assert.equal(m.fetched.length, 2)
  assert.equal(m.delivered.length, 0)
})

test("a capital letter in the owner's address does not make the owner an outsider whose mail needs a check", async t => {
  const bin = mkdtempSync(join(tmpdir(), 'kage-bin-')), was = process.env.PATH
  dirs.push(bin)
  writeFileSync(join(bin, 'claude'), '#!/bin/sh\ncat > /dev/null\necho "HOLD: outside"\n', { mode: 0o755 })
  process.env.PATH = `${bin}:${was}`
  t.after(() => { process.env.PATH = was })
  const mail = { verdicts: {}, dkim: [], from: OWNER, to: [SELF], cc: [], messageId: '<m1@example.com>', references: [], subject: 'Hi', text: 'please look' }
  const m = mailbox({ owner: 'Owner@Example.COM', threads: { 'mail:t1': { mail } } })
  await m.email.send('mail:t1', 'Done.')
  assert.deepEqual([m.sent.length, m.told], [1, []])
})

test('a very long history is cut in the task, which says so', async () => {
  dnsAnswers()
  const old = Array.from({ length: 6000 }, (_, i) => `> old line ${i}`).join('\n')
  const m = mailbox({ messages: [received(await signed(mailFrom(OWNER, { text: `@kage sum up\n\nOn Sun, Nov 1 Sam wrote:\n${old}` })))] })
  await waited()
  const { content } = m.delivered[0]!
  assert.ok(content.length < 25_000, String(content.length))
  assert.match(content, /> old line 0\n/)
  assert.match(content, /cut here: \d+ more characters/i)
})

const DOWN = 'I have not been able to read my mailbox for about 5 minutes (Error: offline), so mail to me gets no answer. I keep trying, and `kage status` shows when it works again.'

async function polled(t: TestContext, polls: string[], noticeLands = () => true) {
  const lines: string[] = [], told: string[] = [], count = polls.length
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(S3Client.prototype, 'send', async () => ({}))
  t.mock.method(SQSClient.prototype, 'send', async () => {
    const next = polls.shift()
    if (next === 'down') throw new Error('offline')
    return next ? {} : parked
  })
  t.mock.method(console, 'error', (...a: unknown[]) => { lines.push(a.join(' ').replace(/^\S+ \[kage\] /, '')) })
  connectEmail({
    mail: { queue: 'https://sqs.test.invalid/q', address: SELF, ownerEmail: OWNER, accessKeyId: 'test', secretAccessKey: 'test' }, saved: { load: () => undefined, save: () => {} } as never,
    name: 'kage', nameOf: async id => id, dir: dirs[0]!, notify: async text => { told.push(text); return noticeLands() }, deliver: () => 'sent', failed: () => {}, inbox: {} as never,
  })
  for (let i = 0; i < count; i++) { await settle(); t.mock.timers.tick(30_000) }
  await settle()
  assert.deepEqual(polls, [])
  return { told, lines: lines.filter(l => l.startsWith('mail poll')) }
}
const times = (n: number, poll: string) => Array.from({ length: n }, () => poll)

test('a queue that cannot be read is logged when it breaks and when it works again, not at every try', async t => {
  const { lines, told } = await polled(t, ['down', 'down', 'down', 'up', 'up', 'down'])
  assert.deepEqual(lines, ['mail poll failed Error: offline', 'mail poll works again', 'mail poll failed Error: offline'])
  assert.deepEqual(told, [])
})

test('a mailbox that stays unreadable for 5 minutes is told to the owner once, and a later outage is told again', async t => {
  const { told } = await polled(t, [...times(30, 'down'), 'up', ...times(9, 'down'), 'up', ...times(11, 'down')])
  assert.deepEqual(told, [DOWN, DOWN])
})

test('an outage notice that did not reach the owner is sent again at the next try', async t => {
  let tries = 0
  const { told } = await polled(t, times(20, 'down'), () => { if (++tries === 1) throw new Error('Slack is down'); return tries === 3 })
  assert.deepEqual(told, [DOWN, DOWN, DOWN])
})

test('a reply inside the owner domain goes out as a reply on the thread, and an unknown thread is refused', async () => {
  const mail = { verdicts: {}, dkim: [], from: OWNER, to: [SELF], cc: [], messageId: '<m1@example.com>', references: [], subject: 'Hi', text: 'please look' }
  const m = mailbox({ threads: { 'mail:t1': { mail } } })
  await m.email.send('mail:t1', 'Done, it is fixed.')
  assert.equal(m.sent.length, 1)
  assert.match(m.sent[0]!, /^In-Reply-To: <m1@example\.com>$/m)
  assert.match(m.sent[0]!, /^Subject: Re: Hi$/m)
  assert.match(m.sent[0]!, /^To: owner@example\.com$/m)
  await assert.rejects(m.email.send('mail:nope', 'x'), /no mail thread mail:nope/)
})

test('a notice names a mail thread by its subject and sender, and a thread Kage does not know has no hash in its name', async () => {
  dnsAnswers()
  const m = mailbox({ messages: [received(await signed(mailFrom(OWNER)))] })
  await waited()
  assert.equal(m.email.threadWords(m.delivered[0]!.meta.thread_ts), 'the email "The report" from owner@example.com')
  assert.equal(m.email.threadWords('email:other'), 'an email thread')
})

test('a read of the mailbox that hangs is given up and counts as a failed one', async t => {
  const lines: string[] = [], hung = new AbortController(), waits: number[] = []
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(AbortSignal, 'timeout', (ms: number) => { waits.push(ms); return hung.signal })
  mailbox()
  t.mock.method(SQSClient.prototype, 'send', (_cmd: unknown, o?: { abortSignal?: AbortSignal }) =>
    new Promise((_, reject) => o?.abortSignal?.addEventListener('abort', () => reject(new Error('gave up')))))
  t.mock.method(console, 'error', (...a: unknown[]) => { lines.push(a.join(' ')) })
  connectEmail({
    mail: { queue: 'https://sqs.test.invalid/q', address: SELF, ownerEmail: OWNER, accessKeyId: 'test', secretAccessKey: 'test' }, saved: { load: () => undefined, save: () => {} } as never,
    name: 'kage', nameOf: async id => id, dir: dirs[0]!, notify: async () => true, deliver: () => 'sent', failed: () => {}, inbox: {} as never,
  })
  await settle()
  hung.abort()
  await settle()
  assert.equal(lines.filter(l => l.includes('mail poll failed Error: gave up')).length, 1)
  assert.ok(waits.every(ms => ms > 20_000), 'longer than the 20 s the queue may hold a read open')
})
