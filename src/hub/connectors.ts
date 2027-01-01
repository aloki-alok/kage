import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { promisify } from 'node:util'
import type { WebClient } from '@slack/web-api'
import { log, logRef } from '../runtime/log.ts'
import { connectEmail } from '../connectors/email.ts'
import { appDeliveries } from '../connectors/github-app.ts'
import { connectGithub } from '../connectors/github.ts'
import { approveSetting } from '../core/github-approve.ts'
import { fixSetting } from '../core/github-fix.ts'
import { connectMeeting } from '../connectors/meeting.ts'
import { connectVoice } from '../connectors/voice.ts'
import { connectSiri, siriTitle, siriWords } from '../connectors/siri.ts'
import { connectSms } from '../connectors/sms.ts'
import { smsSender } from '../connectors/sms-send.ts'
import { hubFiles } from '../runtime/config-files.ts'
import { openSmsStore } from '../runtime/sms-store.ts'
import { smsProvider } from '../core/sms.ts'
import { bridgeClock, startWhatsApp, wahaSeen, wahaUrl } from '../connectors/whatsapp.ts'
import type { connectSlack } from '../connectors/slack/connect.ts'
import { startJobEvents } from './job-events.ts'
import { meetCall } from '../core/meetbot.ts'
import type { Config, Secrets } from '../core/config.ts'
import type { BridgeSeen } from '../core/whatsapp.ts'
import { notesHeardIn } from '../runtime/note-hearing.ts'
import { PORTS } from '../core/connect.ts'
import type { Conversation, Lane } from '../core/conversations.ts'
import { startFailedNote, type Delivery, type Dispatcher } from '../core/sessions.ts'
import type { Task } from '../core/task.ts'
import type { ToSession } from '../runtime/protocol.ts'
import type { Inbox, Store } from '../runtime/store.ts'
import { taskAsOwner } from '../core/gate.ts'
import { noticeOf, ownerLines } from '../core/messages.ts'
import type { ConnectorAsks } from './connector-asks.ts'
import { whatsappLink } from './whatsapp-link.ts'
import { safeReply } from '../core/outbound.ts'

type Options = {
  secrets: Secrets; conn: NonNullable<Config['connectors']>; store: Store; slack: Awaited<ReturnType<typeof connectSlack>>; bot: WebClient
  ping: Parameters<typeof startJobEvents>[0]['ping']
  say: (text: string) => Promise<boolean>
  asks?: ConnectorAsks & { on: () => boolean }
  ownerAnswer: (a: { code: string; behavior: 'allow' | 'deny' }) => void
  ownerSpoke?: (at: number) => void
  NAME: string; CODE: string; DIR: string; d: Dispatcher<ToSession>; inbox: Inbox; emails: string[]
  deliver: (c: Conversation, task: Task, place: string, lane?: Lane, by?: string) => Delivery
  placeOf: (key: string) => string; failed: (m: ToSession) => void
  posted: (cells: string[], kind: string) => void; cardOpen: (key: string) => boolean
  off: () => boolean; appChat: (words: string) => { key: string } | { refused: string }
  schedules: Parameters<typeof startJobEvents>[0]['schedules']; event: Parameters<typeof startJobEvents>[0]['event']; ledgers: Parameters<typeof startJobEvents>[0]['ledgers']; tripwires: Config['tripwires']; shared?: () => readonly string[]
}

type Hooks = {
  replay?: () => ((source: string, payload: string) => Promise<unknown>) | undefined
  where?: (thread: string) => string
  over?: (t: Task, well: boolean) => void
}

export function startConnectors(o: Options) {
  const { secrets, conn, store, slack, CODE, inbox } = o
  const github = startGithub(o)
  const meeting = startMeeting(o)
  const email = startEmail(o, task => whereOf(task))
  const voice = startVoice(o, meeting.on)
  const whatsapp = startWhatsapp(o)
  const siri = startSiri(o)

  const url = wahaUrl(conn.whatsapp?.wahaUrl)
  const asks = o.asks?.on() ? o.asks : undefined
  if (!whatsapp.on) asks?.back(['whatsapp'])
  const clock = bridgeClock({
    on: !!whatsapp.on, minutes: conn.whatsapp?.checkMinutes, look: () => wahaSeen(url, secrets.waha!.WAHA_API_KEY!), at: { url, qr: `${CODE}/waha/qr.sh` }, state: store, heard: whatsapp.on?.catchUp,
    notify: text => !asks ? slack.notifyOwner(text) : noticeOf(text) === 'whatsappBack' ? (asks.back(['whatsapp']), Promise.resolve(true)) : asks.need(['whatsapp'], text),
    ...asks && whatsapp.on && { repair: repairBridge(CODE, whatsappLink({ url, key: secrets.waha!.WAHA_API_KEY! })) },
  })

  const sms = startSms(o)
  const jobs = startJobEvents({ store, inbox, ping: o.ping, notify: text => void o.say(text), schedules: o.schedules, event: o.event, ledgers: o.ledgers, tripwires: o.tripwires, shared: o.shared })

  const hooks = new Map<string, Hooks>(Object.entries({ slack: { replay: () => slack.replay }, github, meeting, email, whatsapp, sms, hook: { replay: () => jobs.replay } }))
  const replies = { ...voice.replies, ...whatsapp.replies, ...email.replies, ...sms.replies, ...github.replies }
  const replayOf = (connector: string) => hooks.get(connector)?.replay?.()
  const whereOf = (t: Task) => hooks.get(t.meta.channel)?.where?.(t.meta.thread_ts) ?? t.meta.place
  const taskOver = (t: Task, well: boolean) => hooks.get(t.meta.channel)?.over?.(t, well)

  return { github: github.on, meeting: meeting.on, email: email.on, voice: voice.on, siri, whatsapp: whatsapp.on, sms: sms.on, replies, replayOf, jobs, clock, taskOver, whereOf, waChat: whatsapp.chat }
}

function startEmail(o: Options, whereOf: (t: Task) => string) {
  const { secrets, conn, store, slack, NAME, DIR, d, inbox, deliver, placeOf } = o
  const email = connectEmail({
    mail: { ...conn.email, teammateEmails: o.emails, accessKeyId: secrets.aws?.accessKeyId, secretAccessKey: secrets.aws?.secretAccessKey }, saved: store, name: NAME, nameOf: slack.nameOf, deliver, inbox, dir: DIR,
    notify: o.say,
    failed: task => void o.say(startFailedNote(whereOf(task), d.lastStartError())),
  })
  const mail = (key: string, text: string) => void email?.send(key, text).catch(e => {
    log('mail reply failed', logRef(key), e)
    void o.say(ownerLines.emailReplyFailed(email?.threadWords(key) ?? placeOf(key), e))
  })
  return { on: email, replies: { mail }, where: email && ((thread: string) => email.threadWords(thread)) }
}

function startVoice(o: Options, meeting: ReturnType<typeof startMeeting>['on']) {
  const { secrets, conn, NAME, d, deliver } = o
  const voice = connectVoice({
    voice: { ...conn.voice, token: secrets.voiceToken }, name: NAME, deliver,
    end: key => { if (key.startsWith('voice:')) d.end(key) },
    slot: key => d.hasFreeSlot(key),
    failed: task => void o.say(startFailedNote(task.meta.place, d.lastStartError())),
  })
  const reply = (key: string, text: string) => { if (!meeting?.say(key, text) && voice?.reply(key, text) === false) void o.say(ownerLines.callOver(text)) }
  return { on: voice, replies: { voice: reply } }
}

const repairBridge = (code: string, link: ReturnType<typeof whatsappLink>) => async (seen: BridgeSeen) => {
  if (!seen.reached) await promisify(execFile)(`${code}/waha/up.sh`, { timeout: 120_000 })
  else await link(true)
}

function appSiri({ appChat }: Options, words: string): string {
  const got = appChat(siriWords(words))
  if ('refused' in got) throw new Error(got.refused)
  return got.key
}

function startSiri(o: Options) {
  const { secrets, conn, slack, bot, d } = o
  const dm = slack.ids.botDm
  return connectSiri({
    siri: { ...conn.siri, token: secrets.siriToken },
    off: o.off,
    async start(words) {
      if (o.off()) return appSiri(o, words)
      const head = await bot.chat.postMessage({ channel: dm, text: `:studio_microphone: ${siriTitle(words)}` })
      const key = `${dm}:${head.ts}`
      o.posted([dm, head.ts!, 'bot', key], 'notice:siri')
      await slack.say(safeReply(siriWords(words)), { channel: dm, thread_ts: head.ts!, kind: 'dm' })
      return key
    },
    asking: key => o.cardOpen(key) || d.status(Date.now()).live.some(l => l.key === key && l.state === 'asking'),
  })
}

function startGithub(o: Options) {
  const { secrets, conn, store, slack, bot, d, inbox, deliver } = o
  const gh = conn.github, app = gh?.app, approve = approveSetting(gh?.approve), fix = fixSetting(gh?.fix)
  const github = app && gh?.login && gh.userId && secrets.githubSecret && secrets.githubAppKey ? connectGithub({ startError: () => d.lastStartError(),
    saved: store, botDm: slack.ids.botDm, ownerId: gh.userId, ownerLogin: gh.login, accounts: gh.accounts?.length ? gh.accounts : [gh.login],
    app: { id: app.id, slug: app.slug, key: secrets.githubAppKey }, secret: secrets.githubSecret, port: gh.port || PORTS.github, missed: appDeliveries({ id: app.id, key: secrets.githubAppKey }),
    post: (text, thread) => bot.chat.postMessage({ channel: slack.ids.botDm, text, ...(thread && { thread_ts: thread }) }).then(r => r.ts, e => { log('github post failed', e); return undefined }),
    deliver: (c, task, place) => deliver(c, task, place),
    notify: text => void o.say(text),
    perHour: gh.perHour || 20, inbox, untake: source => store.untake(source),
    ...(approve && { approve }),
    ...(fix && { fix }),
  }) : undefined
  void github?.listening.then(port => log(`github listening: 127.0.0.1:${port}/github`), e => log('github could not listen', e))
  const replies = {
    gh: (key: string, text: string) => void github?.comment(key, text),
    ghtag: (key: string, text: string) => void github?.commentTagged(key, text),
  }
  return { on: github, replies, replay: () => github?.replay }
}

function startMeeting(o: Options) {
  const { secrets, conn, store, slack, bot, NAME, CODE, d, inbox, deliver } = o
  const meeting = secrets.meetingToken ? connectMeeting({ startError: () => d.lastStartError(),
    token: secrets.meetingToken, port: conn.meeting?.port || PORTS.meeting, botDm: slack.ids.botDm,
    post: text => bot.chat.postMessage({ channel: slack.ids.botDm, text }).then(r => r.ts, e => { log('meeting post failed', e); return undefined }),
    deliver: (c, task, place) => deliver(c, task, place),
    notify: text => void o.say(text),
    perHour: conn.meeting?.perHour || 10, inbox, untake: source => store.untake(source), name: NAME,
    end: key => { if (meetCall(key)) d.end(key) },
  }) : undefined
  void meeting?.listening.then(port => { log(`meetings on: 127.0.0.1:${port}/meeting`); if (existsSync(`${CODE}/meetbot/node_modules`)) meetbot(o, port) }, e => log('meetings could not listen', e))
  return { on: meeting, replay: () => meeting?.replay }
}

function meetbot(o: Options, port: number) {
  const { secrets, conn, CODE } = o
  const child: ChildProcess = spawn(process.execPath, ['bot.ts'], { cwd: `${CODE}/meetbot`, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'LANG', 'DISPLAY', 'XDG_RUNTIME_DIR', 'PLAYWRIGHT_BROWSERS_PATH'].flatMap(k => (process.env[k] ? [[k, process.env[k]]] : []))), KAGE_MEETBOT_HUB: `http://127.0.0.1:${port}`, KAGE_MEETBOT_TOKEN: secrets.meetingToken ?? "", KAGE_MEETBOT_PIPELINE: conn.meeting?.agentApi && conn.meeting.agentId ? JSON.stringify({ api: conn.meeting.agentApi, agent: conn.meeting.agentId }) : "", KAGE_MEETBOT_PIPELINE_KEY: secrets.voiceAgentKey ?? "" } })
  const lines = (b: Buffer) => { for (const l of b.toString().split('\n')) if (l.trim()) log(`meetbot: ${l.replace(/^\S+Z /, '')}`) }
  child.stdout?.on('data', lines)
  child.stderr?.on('data', lines)
  child.on('exit', (code: number | null) => { log(`meetbot exited (${code}), starting it again in 10 s`); setTimeout(() => meetbot(o, port), 10_000).unref() })
  process.once('exit', () => { child.kill() })
}

function startWhatsapp(o: Options) {
  const { secrets, conn, slack, DIR, NAME, inbox, deliver, failed, store, placeOf } = o
  const whatsapp = conn.whatsapp?.on !== false && secrets.waha?.WAHA_API_KEY ? startWhatsApp({
    dir: DIR, name: NAME, owner: slack.ownerName, waha: secrets.waha, whatsapp: conn.whatsapp ?? {}, inbox, saved: store,
    notify: slack.notifyOwner, hearing: notesHeardIn(conn.whatsapp?.voiceNotes, `${DIR}/talk/voice-notes`),
    memory: conn.whatsapp?.memory || `${DIR}/wa-notes`, ownerAnswer: o.ownerAnswer, ownerSpoke: o.ownerSpoke,
    onTask(t) {
      const task = taskAsOwner({
        content: t.content, said: t.said,
        meta: { channel: 'whatsapp', thread_ts: t.chat, place: t.place, permalink: '' },
        origin: { channel: 'whatsapp', ts: t.chat }, ...(t.source && { source: t.source }),
      })
      log('whatsapp task in', logRef(t.chat))
      if (deliver({ connector: 'whatsapp', chat: t.chat, kind: 'chat' }, task, t.place) === 'failed') failed(task)
    },
  }) : undefined
  const wa = (key: string, text: string, read?: Task[]) => void whatsapp?.send(key, text, read?.flatMap(t => t.source?.startsWith('wa:') ? [t.source] : [])).catch(e => {
    log('whatsapp send failed in', logRef(key), e)
    void o.say(ownerLines.whatsappSendFailed(whatsapp?.chatWords(key.slice('wa:'.length)) ?? placeOf(key), e))
  })
  return {
    on: whatsapp, replies: { wa }, replay: () => whatsapp?.replay,
    where: whatsapp && ((thread: string) => whatsapp.chatWords(thread)),
    over: (t: Task, well: boolean) => { whatsapp?.taskOver(t.meta.thread_ts, t.source ?? '', well) },
    chat: (key: string) => whatsapp && key.startsWith('wa:') ? { takeOver: () => whatsapp.takeOver(key.slice('wa:'.length)), stop: () => whatsapp.stopAnswering(key.slice('wa:'.length)) } : undefined,
  }
}

function startSms(o: Options) {
  const sms = openSms(o)
  const reply = (key: string, text: string) => void sms?.connector.reply(key, text)
  return { on: sms, replies: { sms: reply }, replay: () => sms?.connector.replay }
}

function openSms(o: Options) {
  const { conn, secrets, bot, d, DIR } = o
  const c = conn.sms
  const provider = smsProvider(c)
  const creds = provider === 'twilio' ? c?.accountSid && secrets.twilioAuthToken : secrets.telnyxApiKey && c?.telnyxPublicKey
  if (!c || c.on === false || !c.from || !c.publicUrl || !creds) return undefined
  const keys = { accountSid: c.accountSid ?? undefined, twilioAuthToken: secrets.twilioAuthToken ?? undefined, telnyxApiKey: secrets.telnyxApiKey ?? undefined }
  const store = openSmsStore(hubFiles(DIR).db)
  const connector = connectSms({
    provider, from: c.from, port: c.port || PORTS.sms, publicUrl: c.publicUrl, perHour: c.perHour || 30, perMinute: c.perMinute || 30,
    twilioAuthToken: keys.twilioAuthToken, telnyxPublicKey: c.telnyxPublicKey ?? undefined,
    send: smsSender({ provider, statusUrl: c.publicUrl, ...keys }),
    store, inbox: o.inbox, deliver: (conversation, task, place) => o.deliver(conversation, task, place),
    notify: text => void o.say(text),
    post: async (thread, text) => {
      const [channel, ts] = thread.split(':')
      if (!channel) return false
      return bot.chat.postMessage({ channel, text, ...(ts && /^\d+\.\d+$/.test(ts) && { thread_ts: ts }) })
        .then(r => r.ok === true, e => { log('sms report post failed', e); return false })
    },
    startError: () => d.lastStartError(),
  })
  void connector.listening.then(port => log(`sms on: 127.0.0.1:${port}/sms`), e => log('sms could not listen', e))
  return { connector, campaigns: store }
}
