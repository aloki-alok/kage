import { instructions, ownerProfileLines } from '../core/instructions.ts'
import { slackReadTools } from './slack-read-tools.ts'
import type { WebClient } from '@slack/web-api'
import { mkdirSync } from 'node:fs'
import { z } from 'zod'
import { log } from './log.ts'
import { cardLine } from '../core/thread-answer.ts'
import { approvalCardBody, approvalCardText } from './approval-card.ts'
import type { AfkCommand } from '../core/afk.ts'
import type { Schedule } from '../core/cron.ts'
import type { TuneArg } from './probe-jobs.ts'
import type { NewJob } from './schedule-edits.ts'
import type { ChannelReply } from './protocol.ts'
import { addressed, foreignAgentRefusal, mentionedIds } from '../core/agents.ts'
import { filesFolderName } from '../core/conversations.ts'
import { askedByOwner, lowestSender, plainName, teammateOf, type Sender } from '../core/gate.ts'
import { postedBy } from '../core/ledgers.ts'
import { postEvent } from '../core/post-kinds.ts'
import type { Ledgers } from './ledger.ts'
import { layoutRefusal, ownerPost, safeReply, secretRefusal, splitForSlack, type Signer } from '../core/outbound.ts'
import type { About } from '../core/roundup.ts'
import type { Task } from '../core/task.ts'
import type { AskOwner, Manage } from './kagelets/manager.ts'
import type { kageletMemory } from './kagelets/memory.ts'
import type { EventKind } from '../core/events.ts'
import { slackPlain } from '../core/outbound.ts'
import { changeRefusal } from './tools/slack-people.ts'
import { slackTools } from './tools/slack-tools.ts'
import { offered, type ToolName } from '../core/tool-table.ts'
import { scheduleTools } from './tools/schedule-tools.ts'
import { kageletTools } from './tools/kagelet-tools.ts'
import { dbReadTools } from './tools/db-read-tools.ts'
import { ownerTools } from './tools/owner-tools.ts'
import { dreamTools } from './tools/dream-tools.ts'
import { reportTools, type SessionReport } from './tools/report-tools.ts'
import { issueLinkTools, type IssueLinks } from './tools/issue-link-tools.ts'
import type { DreamSend, NewFlag } from '../core/dream.ts'
import { browserTools } from './tools/browser-tools.ts'
import type { SendJudge } from './tools/browser-send.ts'
import type { Clock } from './tools/browser-settle.ts'
import { screenTools } from './tools/screen-tools.ts'
import { phoneTools } from './tools/phone-tools.ts'
import { profileTools } from './tools/profile-tools.ts'
import { thoughtTools } from './tools/thought-tools.ts'
import { appTools, type AppHand } from './tools/app-tools.ts'
import { googleTools } from './tools/google-tools.ts'
import { WEB_SEARCH_FIRST, type WebSearch, webSearchTools } from './tools/web-search-tools.ts'
import type { GoogleApi } from './google-api.ts'
import type { FactKey, Source } from '../core/owner-profile.ts'
import type { ScreenRecorder } from './screen.ts'
import { smsTools, type SmsCampaigns } from './tools/sms-tools.ts'
import { answersInThread, SEEN_REACTION } from '../core/blocks.ts'
import type { FollowDesk } from '../core/follow.ts'
import type { WaChatDesk } from '../core/whatsapp.ts'
import { askMemory, type Judge } from './tools/ask-judge.ts'
import { clearFor, closedIn, followedPlace, postAsFollowed, type FollowedPlace } from './followed-place.ts'
import { followTools } from './tools/follow-tools.ts'
import type { TrustLine, TrustMode } from '../core/trust.ts'

export type Result = { text: string; isError?: true }
export type KageTool = { name: ToolName; description: string; shape: z.ZodRawShape; run: (args: Record<string, unknown>, stopped?: AbortSignal) => Promise<Result> }
export type SentForPeople = { foot: Signer; onlyOnOwnerAsk: boolean }
export type ToolContext = {
  o: SessionOptions; Title: string; bot: WebClient; user: WebClient; s: z.ZodString
  taskChannels: Set<string>; ownerTask: Map<string, boolean>; unanswered: Map<string, { channel: string; ts: string }[]>
  askers: Map<string, { id: string; name: string } | undefined>; agents: Map<string, Task['agent']>; sentForPeople: Map<string, SentForPeople>
  dmThread: Map<string, string>; links: Map<string, string>; names: Record<string, string>; asks: ReturnType<typeof askMemory>
  react: (channel: string, ts: string, name: string) => void
  post: (key: string, channel: string, thread_ts: string | undefined, text: string, to?: { tag?: string }, ack?: boolean) => Promise<{ via: string; where: string } | { held: string }>
  change: (a: { channel: string; ts: string; text?: string; wide?: boolean }, ping: boolean) => Promise<Result>
  nameMentions: (text: string) => Promise<void>
  append: Ledgers['add']; ledger: Ledgers['text']; filesOf: (channel: string, thread_ts: string) => string
  jobRun: () => boolean
  ownerAsks: () => Task[]
  turnIsOwners: () => boolean
  need: () => string | undefined
  needId: () => string | undefined
  job: () => string | undefined
  ownerNow: (key: string) => boolean; ownerOnly: (a: Record<string, unknown>) => boolean; ownerActs: (a: Record<string, unknown>) => boolean; pingIn: (channel: string) => boolean
  name: string | undefined
  followed: FollowedPlace
  unseenMention: (text: string, also?: readonly string[]) => string | undefined
}

export const threadPing = (o: { title: string; bot: WebClient; user: WebClient; thread: (key: string) => { chat: string; thread?: string } | undefined; posted: (cells: string[]) => void }) =>
  async (key: string, text: string, job: string): Promise<boolean> => {
    const c = o.thread(key)
    if (!c) return false
    return postAsKage(o, c.chat, c.thread, text).then(r => { o.posted([c.chat, r.ts, r.by, key]); return true })
      .catch(e => { log('could not post a tripwire ping', job, e?.data?.error ?? e); return false })
  }
export const homeThread = (o: { title: string; bot: WebClient; user: WebClient; ids: { owner: string; bot: string; botDm: string } }) =>
  async (owners: string[], name: string): Promise<string> => {
    const others = [...new Set(owners)].filter(u => u !== o.ids.owner)
    const channel = others.length ? (await o.user.conversations.open({ users: [o.ids.bot, ...others].join(',') })).channel?.id : o.ids.botDm
    if (!channel) throw new Error('Slack opened no group DM')
    const r = await postAsKage(o, channel, undefined, `Kagelet *${name}* posts its work in this thread.`)
    const link = (await o.user.chat.getPermalink({ channel, message_ts: r.ts })).permalink
    if (!link) throw new Error('Slack gave no link for the home thread')
    return link
  }
type Posted = { ts: string; by: 'bot' | 'owner' }
export async function postAsKage(o: { title: string; bot: WebClient; user: WebClient }, channel: string, thread_ts: string | undefined, text: string, signer?: Signer): Promise<Posted>
export async function postAsKage(o: { title: string; bot: WebClient; user: WebClient }, channel: string, thread_ts: string | undefined, text: string, signer: Signer, asOwner: false): Promise<Posted | undefined>
export async function postAsKage(o: { title: string; bot: WebClient; user: WebClient }, channel: string, thread_ts: string | undefined, text: string,
  signer: Signer = {}, asOwner = true): Promise<Posted | undefined> {
  try {
    const r = await o.bot.chat.postMessage({ channel, thread_ts, ...signer.via || signer.asked || signer.scheduled ? ownerPost(o.title, text, signer) : { text }, unfurl_links: false })
    return { ts: r.ts!, by: 'bot' }
  } catch (e: any) {
    if (!['not_in_channel', 'channel_not_found'].includes(e?.data?.error)) throw e
    if (!asOwner) return
    const r = await o.user.chat.postMessage({ channel, thread_ts, ...ownerPost(o.title, text, signer), unfurl_links: false })
    return { ts: r.ts!, by: 'owner' }
  }
}

type SessionOptions = {
  chat?: string; slack?: boolean
  appHolds?: () => boolean
  markHandled?: (m: { thread: string; what: string; why: string }) => { text: string } | { refused: string }
  cardPosted?: (c: { id: string; tool: string; channel: string; ts: string; body?: string }) => void
  appLater?: (id: string, post: () => Promise<void>) => void
  cardOut?: (c: { id: string; tool: string; description: string; place: string; preview: string }) => void
  title: string
  bot: WebClient
  user: WebClient
  owner: () => string
  botDm: () => string
  dir: string
  ledgers: Ledgers
  send: (m: ChannelReply) => boolean | void
  memory: { own: string; owner: string }
  schedules?: { add(j: NewJob): string | void | Promise<string | void>; remove(id: string): void; removeAnywhere?(id: string): string | undefined; list(): Schedule[]; tune?(id: string, t: TuneArg): string | void; scripts?: { approve(id: string, yes: { by: 'kage' | 'owner'; what: string }): string | undefined; ask(id: string, why: string): string | undefined }; hookUrl?(id: string): string | undefined; restore?(id: string): string | undefined; move?(id: string, to: string): string | undefined; measures?: { approve(id: string, command: string): string | undefined; forget(id: string): void } }
  afk?: (c: AfkCommand) => Promise<string>
  follow?: FollowDesk; waChat?: WaChatDesk
  turnSender?: () => Sender | undefined
  turn?: () => Task[]
  onAck?: (channel: string, ts: string, text: string) => void; calm?: { on: () => boolean; keep: (from: string, text: string, about?: About) => boolean; more: (line?: number) => string }; onChange?: (channel: string, ts: string) => void; waSelf?: () => string | undefined
  ownerChannel?: () => string | undefined; tellOwner?: (text: string) => void
  kagelet?: string; handedOnly: () => boolean
  dreaming?: string
  dreamLessons?: (a: DreamSend) => string
  flagKnowledge?: (f: NewFlag) => void
  report?: SessionReport
  issueLinks?: IssueLinks
  tagWaits?: () => boolean
  kageletMemory?: ReturnType<typeof kageletMemory>
  dbRead?: { command: () => string | undefined; maxRows: number; timeoutMs?: number }
  dbRoutes?: { routes: () => Record<string, string>; teammateRoutes?: () => string[]; maxRows: number }
  kagelets?: { list(): string; manage(a: Manage, ask?: AskOwner): Promise<string> }
  app?: AppHand
  settings?: { set(key: string, value: unknown): void }
  trust?: { mode: () => TrustMode; lines: () => TrustLine[] }
  approve?: (tool: string, description: string, input: Record<string, unknown>) => Promise<boolean>
  event?: (kind: EventKind, detail: string) => void; sendJudge?: SendJudge; judge?: Judge; decidePolicy?: string | null
  browser?: { call(op: string, args: Record<string, unknown>): Promise<unknown>; block: string[]; clock?: Clock }
  meetbot?: { join(link: string): string }
  google?: Pick<GoogleApi, 'search' | 'read' | 'upcoming'>; webSearch?: WebSearch
  profile?: { block(): string; set(key: FactKey, value: string, source: Source): void; forget(key: FactKey): void }
  phone?: { people: () => string[]; ownerJob: (id: string) => boolean; dial: (who: string, reason: string) => Promise<string> }
  sms?: SmsCampaigns
  screen?: ScreenRecorder; shellRefusal?: (command: string) => string | undefined
  foreignAgents?: () => readonly string[]
  onReport?: (r: { needs: string; output: string; summary: string }) => void
  message?: (to: string, text: string) => string
  toManager?: (needs: string) => string
  tellKagelet?: (name: string, text: string, runNow: boolean, askedIn?: { channel: string; thread_ts: string }, needId?: string) => string | Promise<string>
}
type Thread = {
  o: SessionOptions; Title: string; bot: WebClient; user: WebClient
  append: Ledgers['add']; ledger: Ledgers['text']; filesOf: (channel: string, thread_ts: string) => string
  taskChannels: Set<string>; ownerTask: Map<string, boolean>; unanswered: Map<string, { channel: string; ts: string }[]>
  askers: Map<string, { id: string; name: string } | undefined>; agents: Map<string, Task['agent']>
  sentForPeople: Map<string, SentForPeople>; footers: Map<string, Signer>; scheduledRun: Map<string, boolean>
  dmThread: Map<string, string>; links: Map<string, string>; asked: Set<string>
  names: Record<string, string>; seenIds: Set<string>; heldOnce: Set<string>; asks: ReturnType<typeof askMemory>
  followed: FollowedPlace; latest?: Task; job?: string; need?: string; needId?: string; jobThread: string; where: string
}

export function sessionTools(o: SessionOptions) {
  const t: Thread = {
    o, Title: o.title, bot: o.bot, user: o.user, append: o.ledgers.add, ledger: o.ledgers.text,
    filesOf: (channel: string, thread_ts: string) => `${o.dir}/files/${filesFolderName(channel, thread_ts)}`,
    taskChannels: new Set(), ownerTask: new Map(), unanswered: new Map(), askers: new Map(), agents: new Map(),
    sentForPeople: new Map(), footers: new Map(), scheduledRun: new Map(), dmThread: new Map(), links: new Map(), asked: new Set(),
    names: {}, seenIds: new Set(), heldOnce: new Set(), asks: askMemory(), followed: followedPlace(o.turn, () => o.turnSender?.()), jobThread: '', where: 'a thread',
  }
  const { Title, bot, user, taskChannels, ownerTask, unanswered, askers, agents, sentForPeople, dmThread, links, names, append, ledger, filesOf } = t
  const turnSender = () => o.turn ? (o.turn().length ? lowestSender(o.turn()) : undefined) : o.turnSender?.()
  const turnIsOwners = () => (turnSender() ?? 'owner') === 'owner'
  const ownerNow = (key: string) => ownerTask.get(key) === true && turnIsOwners()
  const ownerAsks = () => {
    const open = o.turn?.() ?? []
    return (open.length ? open : t.latest ? [t.latest] : []).filter(askedByOwner)
  }
  const ownerOnly = (a: Record<string, unknown>) => ownerNow(`${String(a.channel)}:${String(a.thread_ts)}`)
  const ownerActs = (a: Record<string, unknown>) => ownerOnly(a) && a.channel !== 'voice' && !agents.get(`${a.channel}:${a.thread_ts}`)
  const pingIn = (channel: string) => [...ownerTask.keys()].some(k => k.startsWith(`${channel}:`) && ownerNow(k))
  const c: ToolContext = {
    o, Title, bot, user, s: z.string(), taskChannels, ownerTask, unanswered, askers, agents, sentForPeople, dmThread, links, asks: t.asks,
    react: (channel, ts, name) => react(t, channel, ts, name), post: (...a) => post(t, ...a), change: async (a, ping) => await changeRefusal(c, a) ?? change(t, a, ping), nameMentions: text => nameMentions(t, text),
    names, append, ledger, filesOf, ownerAsks, turnIsOwners, jobRun: () => t.job !== undefined || t.need !== undefined, job: () => t.job, need: () => t.need, needId: () => t.needId, ownerNow, ownerOnly, ownerActs, pingIn, followed: t.followed, name: o.kagelet, unseenMention: (text, also) => unseenMention(t, text, also),
  }
  const ownerRead = (a: Record<string, unknown>) => ownerOnly(a) && !agents.get(`${a.channel}:${a.thread_ts}`)
  const reads = o.kagelet || o.dreaming ? [] : slackReadTools(user, ownerRead)
  const tools = [...slackTools(c), ...scheduleTools(c), ...kageletTools(c), ...dbReadTools(c), ...phoneTools(c), ...ownerTools(c), ...smsTools(c), ...browserTools(c), ...screenTools(c), ...dreamTools(c), ...reportTools(c), ...issueLinkTools(c), ...profileTools(c), ...thoughtTools(c), ...appTools(c), ...googleTools(c), ...webSearchTools(c), ...followTools(c), ...reads].filter(offered(o.slack !== false)).map(closedIn(t.followed, ownerActs))
  return {
    tools,
    instructions: [instructions(Title, o.memory, !!o.browser, o.kagelet ? { kagelet: o.kagelet, handedOnly: o.handedOnly() } : o.dreaming ? { dreaming: o.dreaming } : undefined, o.slack !== false, o.calm?.on()), ...tools.some(x => x.name === 'web_search') ? [WEB_SEARCH_FIRST] : []].join('\n\n'),
    profile: o.profile && (() => ownerProfileLines(o.profile!.block())),
    onTask: (m: Task) => onTask(t, m), resumed: t.asks.resumed, cardDenied: t.asks.cardDenied,
    askOwner: (p: { id: string; tool: string; description: string; preview: string; thread?: { channel: string; thread_ts: string } }) => askOwner(t, p),
  }
}

function react({ o, bot, user, asked }: Thread, channel: string, ts: string, name: string) {
  const c = channel === o.botDm() ? bot : user, at = `${channel}:${ts}`
  void c.reactions.remove({ channel, timestamp: ts, name: SEEN_REACTION }).catch(e => { if (e?.data?.error !== 'no_reaction') log('could not take back the seen reaction', channel, e?.data?.error ?? e) })
  if (name === 'scroll') asked.add(at)
  else if (asked.delete(at)) void c.reactions.remove({ channel, timestamp: ts, name: 'scroll' }).catch(() => {})
  return c.reactions.add({ channel, timestamp: ts, name }).catch(() => {})
}

function unseenMention({ o, seenIds, heldOnce }: Thread, text: string, also: readonly string[] = []) {
  const ids = mentionedIds(text).filter(id => !seenIds.has(id) && !also.includes(id) && id !== o.owner())
  const fresh = ids.filter(id => !heldOnce.has(id))
  for (const id of ids) { if (heldOnce.has(id)) seenIds.add(id); else heldOnce.add(id) }
  return fresh.length ? `not sent: ${fresh.map(id => `<@${id}>`).join(', ')} is not anyone in this thread's tasks, so the mention may be a wrong or remembered id that pings a stranger. Check who it is; if it is right, send the same message again and it goes.` : undefined
}

async function nameMentions({ user, names }: Thread, text: string) {
  for (const id of mentionedIds(text)) {
    if (names[id!]) continue
    const u = await user.users.info({ user: id! }).catch(() => null)
    const p = u?.user as { real_name?: string; name?: string; profile?: { display_name?: string } } | undefined
    if (p) names[id!] = plainName(p.profile?.display_name || p.real_name || p.name || id!)
  }
}

async function post(t: Thread, key: string, channel: string, thread_ts: string | undefined, text: string, to: { tag?: string } = {}, ack = false) {
  const { o, Title, askers, scheduledRun, append, footers } = t
  const NOBODY = { via: 'nobody: not posted, because the pickup reaction already says it from the owner\'s account', where: `channel ${channel}` }
  const followed = t.followed.in(channel)
  if (followed && ack) return { ...NOBODY, via: 'nobody: not posted, because the people here see only answers' }
  if (followed) {
    const r = await postAsFollowed({ title: Title, desk: o.follow, send: async m => {
      const ts = (await t.user.chat.postMessage({ channel, ...m, unfurl_links: false })).ts!
      append('posted', [channel, ts, 'owner', key])
      footers.set(`${channel}:${ts}`, {})
      return ts
    } }, followed, thread_ts, text)
    return 'held' in r ? r : { via: 'the owner\'s account', where: `channel ${channel}, ts ${r.sent.join(', ')}${r.cut ? '. You no longer carry on this conversation: it ended before the rest was posted, so do not post the rest' : ''}` }
  }
  let parts = splitForSlack(safeReply(text).trim() || '(empty reply)')
  if (to.tag) parts = addressed(parts, to.tag)
  const signer = { asked: askers.get(key)?.name, via: o.kagelet, scheduled: scheduledRun.get(key) && channel !== o.botDm() }
  let via = Title, sent: string[] = []
  for (const part of parts) {
    const r = ack ? await postAsKage(o, channel, thread_ts, part, signer, false) : await postAsKage(o, channel, thread_ts, part, signer)
    if (!r) { o.ledgers.event(postEvent('ack-skipped', 'none', channel)); return NOBODY }
    append('posted', [channel, r.ts, r.by, key, ...t.job && key === t.jobThread && key.startsWith(`${channel}:`) ? [t.job] : []])
    if (r.by === 'owner') footers.set(`${channel}:${r.ts}`, signer)
    sent.push(r.ts); if (ack && channel === o.botDm() && r.by === 'bot') o.onAck?.(channel, r.ts, part)
    thread_ts ??= r.ts
    if (r.by === 'owner') via = `your account (${Title} is not in this conversation)`
  }
  return { via, where: `channel ${channel}, ts ${sent.join(', ')}` }
}

async function change(t: Thread, a: { channel: string; ts: string; text?: string; wide?: boolean }, ping: boolean): Promise<Result> {
  const { o, Title, bot, user, agents, sentForPeople, taskChannels, append, ledger, footers } = t
  const toAgent = a.text === undefined ? undefined : foreignAgentRefusal(a.text, o.foreignAgents?.() ?? [], [...agents].filter(([k]) => k.startsWith(`${a.channel}:`)).map(([, v]) => v?.tag))
  if (toAgent) return { isError: true, text: toAgent }
  const tag = sentForPeople.get(`${a.channel}:${a.ts}`)
  if (tag !== undefined) return changeForPeople(t, a, tag.foot)
  if (a.channel !== o.botDm() && !taskChannels.has(a.channel)) return { isError: true, text: `refused: no task in this session came from ${a.channel}` }
  const by = postedBy(ledger('posted'), a.channel, a.ts)
  if (!by) return { isError: true, text: `refused: ${Title} did not post that message, or it is already deleted` }
  const client = by === 'bot' ? bot : user, followed = t.followed.in(a.channel)
  if (a.text === undefined) {
    if (followed && !ping) return { isError: true, text: 'refused: only the owner may have a message deleted in a conversation you carry on for them. Tell the owner with reply private=true' }
    await client.chat.delete({ channel: a.channel, ts: a.ts })
    o.onChange?.(a.channel, a.ts); append('posted', [a.channel, a.ts, 'deleted'])
    o.ledgers.event(postEvent('deleted', by, a.channel))
    return { text: 'deleted' }
  }
  const refusal = secretRefusal(a.text, { fromOwner: ping })
  if (refusal) return { isError: true, text: refusal }
  const layout = layoutRefusal(a.text, a)
  if (layout) return { isError: true, text: layout }
  const text = safeReply(a.text).trim()
  const held = followed && await clearFor(o.follow, followed, text)
  if (held) return { isError: true, text: held }
  await client.chat.update({ channel: a.channel, ts: a.ts, ...by === 'owner' ? ownerPost(Title, text, footers.get(`${a.channel}:${a.ts}`)) : { text } })
  o.onChange?.(a.channel, a.ts); o.ledgers.event(postEvent('edited', by, a.channel))
  return { text: 'edited' }
}

async function changeForPeople({ o, Title, user, append, sentForPeople }: Thread, a: { channel: string; ts: string; text?: string }, tag: Signer): Promise<Result> {
  if (a.text === undefined) {
    await user.chat.delete({ channel: a.channel, ts: a.ts })
    append('posted', [a.channel, a.ts, 'deleted'])
    o.ledgers.event(postEvent('deleted', 'owner', a.channel))
    sentForPeople.delete(`${a.channel}:${a.ts}`)
    return { text: 'deleted' }
  }
  const no = secretRefusal(a.text, { fromOwner: !tag.asked && !tag.from }) ?? layoutRefusal(a.text)
  if (no) return { isError: true, text: no }
  await user.chat.update({ channel: a.channel, ts: a.ts, ...ownerPost(Title, safeReply(a.text).trim(), tag) })
  o.ledgers.event(postEvent('edited', 'owner', a.channel))
  return { text: 'edited' }
}

function onTask(t: Thread, m: Task) {
  const { o, filesOf, taskChannels, ownerTask, seenIds, askers, scheduledRun, agents, dmThread, unanswered, links } = t
  const key = `${m.meta.channel}:${m.meta.thread_ts}`
  try { mkdirSync(filesOf(m.meta.channel, m.meta.thread_ts), { recursive: true, mode: 0o700 }) } catch (e) { log('files folder', e) }
  taskChannels.add(m.meta.channel)
  ownerTask.set(key, m.fromOwner === true)
  for (const [, id] of m.content.matchAll(/\b([UW][A-Z0-9]+)\b/g)) seenIds.add(id!)
  t.latest = m
  t.followed.heard(m)
  t.job = m.job
  t.need = m.need?.name
  t.needId = m.need?.id
  t.jobThread = key
  askers.set(key, teammateOf(m.content)); t.asks.heard(key, m)
  scheduledRun.set(key, m.scheduled === true)
  agents.set(key, m.agent)
  if (m.origin.channel === o.botDm() && m.origin.thread) dmThread.set(key, m.origin.thread)
  else if (m.origin.ts) dmThread.delete(key)
  if (answersInThread(m)) unanswered.set(key, [...unanswered.get(key) ?? [], m.origin])
  t.where = m.meta.permalink ? `<${m.meta.permalink}|${m.meta.place}>` : m.meta.place
  links.set(key, m.meta.permalink || m.meta.place)
}

async function askOwner(t: Thread, p: { id: string; tool: string; description: string; preview: string; thread?: { channel: string; thread_ts: string } }) {
  const { o, bot, append } = t
  const description = slackPlain((p.description.length > 400 ? `${p.description.slice(0, 400)}...` : p.description).replaceAll('```', "'''").replace(/\s*\n\s*/g, ' '))
  const preview = p.preview.replaceAll('```', "'''")
  const card = { where: t.where, description, preview }
  const toSlack = async () => {
    const r = await bot.chat.postMessage({ channel: o.botDm(), text: approvalCardText({ tool: p.tool, ...card }) })
    append('posted', [o.botDm(), r.ts!, 'card', p.id])
    o.cardPosted?.({ id: p.id, tool: p.tool, channel: o.botDm(), ts: r.ts!, body: approvalCardBody(card) })
  }
  if (o.appHolds?.() && o.appLater) o.appLater(p.id, toSlack)
  else await toSlack()
  o.cardOut?.({ id: p.id, tool: p.tool, description, place: t.where, preview })
  if (p.thread && !t.followed.in(p.thread.channel)) void bot.chat.postMessage({ channel: p.thread.channel, thread_ts: p.thread.thread_ts, text: cardLine(p.tool), unfurl_links: false }).then(
    m => {
      append('posted', [p.thread!.channel, m.ts!, 'card-line', `${p.thread!.channel}:${p.thread!.thread_ts}`])
      o.cardPosted?.({ id: p.id, tool: p.tool, channel: p.thread!.channel, ts: m.ts! })
    },
    e => log('could not show the card in the thread', e?.data?.error ?? e),
  )
}
