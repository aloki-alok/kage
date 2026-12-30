import { DeleteMessageCommand, ReceiveMessageCommand, SQSClient, type Message } from '@aws-sdk/client-sqs'
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2'
import { dkimVerify } from 'mailauth/lib/dkim/verify.js'
import { simpleParser, type AddressObject } from 'mailparser'
import { promises as dns } from 'node:dns'
import { log, logRef } from '../runtime/log.ts'
import { parseSessionKey, type Conversation } from '../core/conversations.ts'
import type { Delivery } from '../core/sessions.ts'
import type { Task } from '../core/task.ts'
import type { Inbox, Saved } from '../runtime/store.ts'
import { claudeOnce, emptyRoom } from '../runtime/claude-once.ts'
import { DEFAULT_MODEL } from '../core/config.ts'
import { attachmentLine, composeReply, earlierLines, emailBody, emailReplyLine, emailTaskLine, emailVerdict, mailName, mailWords, mailTask, replyTargets, signatureUnread, type InboundMail, type MailConfig } from '../core/email.ts'
import { taskAsOther } from '../core/gate.ts'
import { ownerLines } from '../core/messages.ts'

export type Mail = { on?: boolean; address?: string | null; queue?: string | null; ownerEmail?: string | null; region?: string | null; teammateEmails?: string[]; accessKeyId?: string | null; secretAccessKey?: string | null }
export function connectEmail(o: {
  mail: Mail
  saved: Saved
  name: string
  nameOf: (id: string) => Promise<string>
  deliver: (c: Conversation, task: Task, place: string) => Delivery
  failed: (task: Task) => void
  inbox: Inbox
  dir: string
  notify: (text: string) => Promise<boolean>
}) {
  const { mail } = o
  if (mail.on === false || !mail.queue || !mail.address || !mail.ownerEmail) return undefined
  const cfg = {
    self: mail.address, name: o.name, owner: mail.ownerEmail,
    teammates: mail.teammateEmails ?? [],
    domains: [mail.ownerEmail.split('@')[1]!.trim().toLowerCase()],
  }
  const box = startMailbox({
    mail: { ...mail, queue: mail.queue }, saved: o.saved, cfg, inbox: o.inbox, dir: o.dir, notify: o.notify, nameOf: o.nameOf,
    onTask(t) {
      const place = `email thread ${logRef(t.key)}`
      const content = [
        emailTaskLine(t.from, t.sender, t.ask),
        emailReplyLine(t.key, t.sender, cfg.domains[0]!, t.subject),
        attachmentLine(t.attachments ?? []),
        earlierLines(t.quoted),
      ].filter(Boolean).join('\n')
      const task = taskAsOther({
        content,
        meta: { channel: 'email', thread_ts: t.key, place, permalink: '' },
        origin: { channel: 'email', ts: t.key },
      })
      log('mail task,', t.sender, logRef(t.key))
      if (o.deliver(parseSessionKey(t.key)!.conversation, task, place) === 'failed') o.failed(task)
    },
  })
  log(`email on: ${cfg.self}, ${cfg.teammates.length} teammates`)
  return { ...box, allow: (emails: string[]) => { cfg.teammates = emails } }
}

type Thread = { mail: InboundMail }
type MailboxOptions = {
  mail: Mail & { queue: string }; saved: Saved; cfg: MailConfig; inbox: Inbox; dir: string; notify: (text: string) => Promise<boolean>; onTask: (t: MailTaskOut) => void; nameOf: (id: string) => Promise<string>
}
type Mailbox = { o: MailboxOptions; sqs: SQSClient; s3: S3Client; ses: SESv2Client; room: string; threads: Record<string, Thread> }
type MailTaskOut = { key: string; sender: 'owner' | 'teammate'; from: string; subject: string; ask: string; quoted: string; attachments?: string[] }

const addrs = (a?: AddressObject | AddressObject[]) =>
  (Array.isArray(a) ? a : a ? [a] : []).flatMap(x => x.value.map(v => v.address ?? '')).filter(Boolean)
const resolver = new dns.Resolver({ timeout: 5000, tries: 2 })
resolver.setServers(['1.1.1.1', '8.8.8.8', ...dns.getServers()])
const dkimResolver = (name: string, rr: string) => resolver.resolve(name, rr) as Promise<string[] | string[][]>
const list = (v?: string | string[]) => (Array.isArray(v) ? v : v ? v.split(/\s+/) : []).filter(Boolean)

function startMailbox(o: MailboxOptions) {
  const region = o.mail.region || 'us-west-1'
  const credentials = { accessKeyId: o.mail.accessKeyId!, secretAccessKey: o.mail.secretAccessKey! }
  const box: Mailbox = {
    o, room: emptyRoom(o.dir),
    sqs: new SQSClient({ region, credentials }), s3: new S3Client({ region, credentials }), ses: new SESv2Client({ region, credentials }),
    threads: (o.saved.load('mail-threads') ?? {}) as Record<string, Thread>,
  }
  void poll(box)
  return { send: (key: string, text: string) => sendReply(box, key, text), threadWords: (key: string) => box.threads[key] ? mailWords(box.threads[key].mail) : 'an email thread' }
}

type Verdict = { status?: string }
type Received = {
  notificationType: 'Received'; mail: { messageId: string }
  receipt: { action: { bucketName: string; objectKey: string }; spamVerdict?: Verdict; virusVerdict?: Verdict; dmarcVerdict?: Verdict }
}
type Notice = { notificationType?: string; Type?: string; Message?: unknown }
function noticeIn(body: string): Notice {
  const n = (JSON.parse(body) ?? {}) as Notice
  return n.Type === 'Notification' && typeof n.Message === 'string' ? noticeIn(n.Message) : n
}
const isReceived = (n: Notice): n is Received => n.notificationType === 'Received'
const verdictOf = (v: Verdict | undefined) => v?.status ?? 'missing'

async function readMail({ s3, o }: Mailbox, n: Received): Promise<InboundMail> {
  const r = n.receipt
  const res = await s3.send(new GetObjectCommand({ Bucket: r.action.bucketName, Key: r.action.objectKey }))
  const raw = Buffer.from(await res.Body!.transformToByteArray())
  const [dk, p] = await Promise.all([dkimVerify(raw, { resolver: dkimResolver }), simpleParser(raw)])
  const mail: InboundMail = {
    verdicts: { spam: verdictOf(r.spamVerdict), virus: verdictOf(r.virusVerdict), dmarc: verdictOf(r.dmarcVerdict) },
    dkim: dk.results.map(x => ({ domain: x.signingDomain ?? '', selector: x.selector ?? '', pass: x.status?.result === 'pass', ...x.status?.result === 'temperror' && { unread: true as const } })),
    from: addrs(p.from)[0] ?? '',
    to: addrs(p.to),
    cc: addrs(p.cc),
    messageId: p.messageId ?? n.mail.messageId,
    inReplyTo: p.inReplyTo,
    references: list(p.references),
    subject: p.subject ?? '',
    text: p.text ?? '',
    ...p.headers.has('auto-submitted') && { autoSubmitted: String(p.headers.get('auto-submitted')) },
    ...p.attachments.length && { attachments: p.attachments.map(a => a.filename ?? a.contentType) },
  }
  if (signatureUnread(mail, o.cfg)) throw new SignatureUnread(mail)
  return mail
}

class SignatureUnread extends Error {
  #mail: InboundMail
  constructor(mail: InboundMail) { super('the DNS lookup of the signature failed'); this.#mail = mail }
  named() { return mailName(this.#mail) }
}

const MAIL_TRIES = 50
async function settle(box: Mailbox, m: Message) {
  if (await settled(box, m)) await box.sqs.send(new DeleteMessageCommand({ QueueUrl: box.o.mail.queue!, ReceiptHandle: m.ReceiptHandle }))
}

async function settled(box: Mailbox, m: Message): Promise<boolean> {
  let notice: Notice
  try { notice = noticeIn(m.Body ?? '{}') } catch (e) { log('mail handling failed, and it can never be read', e); return true }
  try { await handle(box, notice) } catch (e) {
    const last = Number(m.Attributes?.ApproximateReceiveCount ?? 1) >= MAIL_TRIES
    log(last ? 'mail handling failed for the last time, so the mail is dropped' : 'mail handling failed, and the queue sends it again', e)
    if (last) void box.o.notify(ownerLines.emailGivenUp(MAIL_TRIES, e, e instanceof SignatureUnread ? e.named() : undefined))
    return last
  }
  return true
}

async function handle(box: Mailbox, n: Notice) {
  const { o, threads } = box
  if (!isReceived(n)) { log(`mail could not use a queue message: ${String(n.notificationType ?? n.Type ?? 'no type').slice(0, 60)}`); return }
  const mail = await readMail(box, n)
  const source = `mail:${mail.messageId}`
  if (o.inbox.has(source)) return
  const t = mailTask(mail, o.cfg, k => threads[k]?.mail)
  if ('drop' in t) {
    log('mail dropped from', logRef(mail.from), t.drop)
    if (t.forgotTag) void o.notify(ownerLines.emailUntagged(mailName(mail), o.cfg.name))
  } else {
    threads[t.key] = { mail }
    o.saved.save('mail-threads', threads)
    o.onTask({ key: t.key, sender: t.sender, from: mail.from, subject: mail.subject, ask: t.ask, quoted: t.quoted, attachments: mail.attachments })
  }
  o.inbox.take(source, 'mail', null)
}

const POLL_HUNG_MS = 60_000, POLL_AGAIN_MS = 30_000, OUTAGE_MINUTES = 5, OUTAGE_POLLS = OUTAGE_MINUTES * 60_000 / POLL_AGAIN_MS
async function poll(box: Mailbox) {
  const queue = box.o.mail.queue
  let failed = 0, told = false
  for (;;) {
    try {
      const res = await box.sqs.send(new ReceiveMessageCommand({ QueueUrl: queue, WaitTimeSeconds: 20, MessageSystemAttributeNames: ['ApproximateReceiveCount'], MaxNumberOfMessages: 5 }), { abortSignal: AbortSignal.timeout(POLL_HUNG_MS) })
      for (const m of res.Messages ?? []) await settle(box, m)
      if (failed) log('mail poll works again')
      failed = 0
      told = false
    } catch (e) {
      if (!failed++) log('mail poll failed', e)
      if (failed > OUTAGE_POLLS && !told) told = await box.o.notify(ownerLines.mailboxDown(OUTAGE_MINUTES, e)).catch(() => false)
      await new Promise(r => setTimeout(r, POLL_AGAIN_MS))
    }
  }
}

async function sendReply(box: Mailbox, key: string, text: string): Promise<void> {
  const { o } = box
  const t = box.threads[key]
  if (!t) throw new Error(`no mail thread ${key}`)
  const { to, cc } = replyTargets(t.mail, o.cfg)
  const ids = [...new Set([...text.matchAll(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g)].map(m => m[1]!))]
  const names = Object.fromEntries(await Promise.all(ids.map(async id => {
    const name = await o.nameOf(id).catch(() => id)
    return [id, name === id || name === 'unknown' ? '' : name]
  })))
  const name = `${o.cfg.name[0]!.toUpperCase()}${o.cfg.name.slice(1)}`
  const body = emailBody(text, name, names)
  const verdict = await emailVerdict(t.mail, { to, cc }, body, o.cfg,
    (system, prompt) => claudeOnce({ model: DEFAULT_MODEL, system, prompt, cwd: box.room, tools: '' }))
  if (!verdict.send) {
    log('mail reply held for', logRef(key))
    void o.notify(ownerLines.emailHeld([...to, ...cc], verdict.reason, body))
    return
  }
  const raw = composeReply({
    from: `${name} <${o.cfg.self}>`, name, names, to, cc, subject: t.mail.subject,
    inReplyTo: t.mail.messageId, references: [...t.mail.references, t.mail.messageId], text,
  })
  await box.ses.send(new SendEmailCommand({ FromEmailAddress: o.cfg.self, Content: { Raw: { Data: Buffer.from(raw) } } }))
  log('mail sent for', logRef(key), 'to', to.length + cc.length, 'people')
}
