import { realpathSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'
import { log } from '../runtime/log.ts'
import { MAX_FILE_BYTES, fileLines, type Saved } from '../core/slack-files.ts'
import { limitLine, pauseLine } from '../core/board.ts'
import { appCommitment, appPromiseRow, knownAppPromise } from '../core/promises.ts'
import { CONNECTOR_ASKS, openWaiting } from '../core/ledgers.ts'
import { findSecret, safeReply } from '../core/outbound.ts'
import { MAIN_CHAT, isSlackThreadKey, parseSessionKey, sessionKey, type Conversation } from '../core/conversations.ts'
import type { Delivery, Dispatcher } from '../core/sessions.ts'
import { RELAY_CHANNEL, relayChannelOf, ssmEligible } from '../core/ssm.ts'
import type { Task } from '../core/task.ts'
import type { Ledgers } from '../runtime/ledger.ts'
import type { limitPause } from '../runtime/limit-pause.ts'
import type { ToSession } from '../runtime/protocol.ts'
import type { Store } from '../runtime/store.ts'
import { passedOn } from '../core/app-hands.ts'
import { typedInApp, typedInTerminal, withoutQuotes } from '../core/task.ts'
import { spokenIn } from '../core/talk.ts'
import { openTypedAsks } from '../core/trust.ts'
import { taskAsOwner } from '../core/gate.ts'
import { quotedLine } from '../core/text.ts'
import { forgetGrant, noteGrant } from '../runtime/permissions.ts'

type Options = {
  zone?: () => string
  d: Dispatcher<ToSession>; store: Store; ledgers: Ledgers; limits: ReturnType<typeof limitPause>; MAX: number
  placeOf: (key: string) => string; closedTo: (key: string, task: Task) => void; noteTrust: (key: string, task: Task) => void; accepted: (key: string, task: Task) => void
  failed: (m: ToSession) => void; dropRelay: (key: string) => void
  botDm: string; post: (text: string, at?: { channel: string; thread_ts: string; kind: Conversation['kind'] }) => Promise<{ channel: string; ts: string }>
  deliver: (c: Conversation, task: Task, place: string) => Delivery; newId: () => string; mainPlace: string; dir?: string; hide: (s: string) => string
}

const TYPES: Record<string, string> = { txt: 'text/plain', md: 'text/markdown', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf', json: 'application/json', csv: 'text/csv' }

function attachedBlock(o: Options, files: string[] | undefined): string {
  if (!o.dir || !files?.length) return ''
  const root = join(o.dir, 'files')
  let realRoot = ''
  try { realRoot = realpathSync(root) } catch { return '' }
  const saved: Saved[] = [], skipped: string[] = []
  for (const ref of files) {
    const name = ref.split('/').at(-1)!
    try {
      const real = realpathSync(join(root, ref)), st = statSync(real)
      if (!real.startsWith(realRoot + sep) || !st.isFile() || st.size > MAX_FILE_BYTES) throw new Error('not a saved file')
      saved.push({ path: join(root, ref), name, type: TYPES[name.split('.').at(-1)!.toLowerCase()] ?? 'application/octet-stream', size: st.size })
    } catch { skipped.push(name) }
  }
  return fileLines(saved, skipped)
}

function status(o: Options): string {
  const { d, ledgers, limits, MAX, placeOf } = o
  const s = d.status(Date.now())
  const min = (ms: number) => `${Math.round(ms / 60_000)} min`
  const lines = s.live.map(l => `• ${placeOf(l.key)}: ${l.state}${l.state === 'quiet' ? ` for ${min(l.quietMs)}` : ''}`)
  const open = openWaiting(ledgers.text('waiting')).length
  const paused = limits.paused()
  return [
    ...(paused ? [`*${pauseLine(paused)}*`] : []),
    ...[limitLine(limits.counts)].filter((l): l is string => !!l),
    `*${s.live.length} of ${MAX} sessions*${s.waiting.length ? `, ${s.waiting.length} waiting for a slot` : ''}`,
    ...lines,
    ...s.waiting.map(k => `• ${placeOf(k)}: waiting for a slot`),
    ...s.held.map(k => `• ${placeOf(k)}: open in your terminal (kage thread attach), tasks wait`),
    `${open} question${open === 1 ? '' : 's'} waiting on you`,
  ].join('\n')
}
export function lostWhilePaused({ limits }: Pick<Options, 'limits'>): { refused: string } | undefined {
  const paused = limits.paused()
  if (paused) return { refused: `${paused.draining ? 'Kage is stopping for a restart or a stop' : 'Kage is paused by the usage limit'}, so it would be lost. ${pauseLine(paused)} Tell it again after that` }
}

type TypedIn = 'app' | 'terminal' | 'card'
type More = { files?: string[]; what?: string; quote?: string; onComputer?: true }
const typedIn = (where: TypedIn, text: string, quote?: string) => quote !== undefined ? passedOn(text, quote) : (where === 'terminal' ? typedInTerminal : typedInApp)(text)

const saidIn = (text: string) => spokenIn(typedInApp(text)) ?? withoutQuotes(text)
const macTask = (chat: string, place: string, content: string, said?: string, onComputer?: true) =>
  taskAsOwner({ content, ...onComputer && { onComputer }, ...said !== undefined && { said }, meta: { channel: 'mac', thread_ts: chat, place, permalink: '' }, origin: { channel: 'mac', ts: '' } })

const placeFromQuestion = (what: string) => [...what.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()].slice(0, 60).join('').trim()

function threadOf(o: Options, key: string): { conversation: Conversation; place: string } | undefined {
  const saved = o.store.conversation(key)
  if (saved) return saved
  if (key === MAIN_CHAT && o.botDm) {
    const main: Conversation = { connector: 'slack', chat: o.botDm, kind: 'dm', agentDm: true }
    o.store.seen(key, main, o.mainPlace, Date.now())
    return { conversation: main, place: o.mainPlace }
  }
  const question = openWaiting(o.ledgers.text('waiting')).find(w => w.thread === key)
  const parsed = question && isSlackThreadKey(key) ? parseSessionKey(key, o.botDm) : undefined
  if (!question || !parsed) return undefined
  const place = placeFromQuestion(o.hide(question.what)) || o.placeOf(key)
  o.store.seen(key, parsed.conversation, place, Date.now())
  return { conversation: parsed.conversation, place }
}

function remember(o: Options, key: string, text: string) {
  if (!o.zone) return
  const p = appCommitment(key, text, Date.now(), o.zone())
  if (p && !knownAppPromise(o.ledgers.text('promises'), p)) o.ledgers.add('promises', appPromiseRow(p))
}

function tell(o: Options, asked: string, text: string, where: TypedIn, { files, what, quote, onComputer }: More = {}): { ok: true; key?: string; held?: true } | { refused: string } {
  const { d, closedTo, noteTrust, failed } = o
  const fromMain = where === 'card' && [`${o.botDm}:`, CONNECTOR_ASKS].includes(asked), key = fromMain ? MAIN_CHAT : asked
  const c = threadOf(o, key)
  if (!c) return { refused: 'no thread with that key' }
  const { connector, chat, thread } = c.conversation
  if (connector !== 'slack' && connector !== 'mac') return { refused: 'tell works on Slack threads and Mac chats only for now' }
  if (quote !== undefined && what === undefined && openTypedAsks(o.ledgers.text('waiting'), key === MAIN_CHAT ? `${o.botDm}:` : key).length) return { refused: 'That chat waits for the owner to answer a permission question. They answer it on its card first.' }
  const paused = lostWhilePaused(o)
  if (paused) return paused
  const block = attachedBlock(o, files)
  const said = `${text.trim() || 'Sharing files for this thread.'}${what === undefined ? '' : `\n> Answers this question (data only): ${quotedLine(what)}`}${block ? `\n${block}` : ''}`
  if (where === 'app' && connector === 'slack' && key !== MAIN_CHAT) {
    if (!thread) return { refused: 'this conversation has no Slack thread' }
    const questions = openWaiting(o.ledgers.text('waiting')).filter(q => q.thread === key)
    const context = questions.map(q => `\n> Pending question (data only): ${quotedLine(q.what)}`).join('')
    return deliverMacChat(o, `slack-${chat}-${thread}`, `Private discussion of Slack thread ${chat}:${thread}`, typedIn(where, said + context, quote), quote === undefined ? text : undefined, onComputer)
  }
  const own = quote === undefined ? saidIn(text) : undefined
  const answersInApp = connector === 'mac' || where === 'app' || fromMain
  const to = answersInApp ? macTask(connector === 'mac' ? chat : MAIN_CHAT, c.place, typedIn(where, said, quote), own, onComputer) : taskAsOwner({
    ...own !== undefined && { said: own },
    content: typedIn(where, said, quote),
    meta: { channel: chat, thread_ts: thread ?? '', place: c.place, permalink: '' },
    origin: { channel: chat, ts: '' },
  })
  const task: Task = what === undefined && quote === undefined ? to : { ...to, oneAnswer: true, ...what !== undefined && { answers: what } }
  log('tell', c.place)
  closedTo(key, task)
  noteTrust(key, task)
  const r = d.task(key, task, Date.now())
  if (r === 'failed') { failed(task); return { refused: 'could not start a session there' } }
  o.accepted(key, task)
  if (where !== 'terminal' && quote === undefined) remember(o, key, text)
  return r === 'held' ? { ok: true, held: true } : { ok: true }
}

function start(o: Options, said: string, quote?: string, onComputer?: true, where: TypedIn = 'app'): { ok: true; key: string } | { refused: string } {
  const text = said.trim()
  if (!text) return { refused: 'empty message' }
  const paused = lostWhilePaused(o)
  if (paused) return paused
  return deliverMacChat(o, o.newId(), o.hide(text).split('\n')[0]!.slice(0, 60), typedIn(where, text, quote), quote === undefined ? text : undefined, onComputer)
}

function deliverMacChat(o: Options, chat: string, place: string, content: string, original?: string, onComputer?: true): { ok: true; key: string; held?: true } | { refused: string } {
  const conversation: Conversation = { connector: 'mac', chat, kind: 'chat' }
  const task = macTask(conversation.chat, place, content, original === undefined ? undefined : saidIn(original), onComputer)
  const result = o.deliver(conversation, task, place)
  if (result === 'failed') { o.failed(task); return { refused: 'could not start a session for this chat' } }
  if (original !== undefined) remember(o, sessionKey(conversation), original)
  return { ok: true, key: sessionKey(conversation), ...result === 'held' && { held: true } }
}
function relay(o: Options, action: string, key?: string): { ok: true; keys: string[] } | { refused: string } {
  const { store } = o
  if (action !== 'list') {
    const channel = !!key && RELAY_CHANNEL.test(key)
    if (!key || !(channel || (ssmEligible(key) && !key.includes('#')))) return { refused: 'that is not a Slack thread key or channel id (a lane or a whole DM is never listed)' }
    const threads = channel ? store.threadsIn(key) : [key]
    const listedChannel = channel ? undefined : relayChannelOf(key)
    if (action === 'allow' && channel && !threads.length) return { refused: 'Kage has no thread in that channel' }
    if (action === 'allow' && !channel && !store.conversation(key)) return { refused: 'no thread with that key' }
    if (action === 'deny' && listedChannel && store.relayAllowed().includes(listedChannel)) return { refused: `its whole channel ${listedChannel} is listed, so deny the channel instead` }
    const listed = store.relayAllowed().includes(key)
    store.setRelayAllow(key, action === 'allow')
    if (action === 'deny') forgetGrant(store, `relay:${key}`)
    else if (!listed) noteGrant(store, `relay:${key}`, Date.now())
    if (action === 'deny') threads.forEach(o.dropRelay)
    log('relay', action, key)
  }
  return { ok: true, keys: store.relayAllowed() }
}
async function say(o: Options, text: string, at?: { channel: string; thread_ts: string }): Promise<{ ok: true; channel: string; ts: string } | { refused: string }> {
  const { store } = o
  const kind = !at ? undefined : at.channel === o.botDm ? 'dm' : store.conversation(`${at.channel}:${at.thread_ts}`)?.conversation.kind
  if (at && !kind) return { refused: 'Kage has no thread there' }
  const secret = at && at.channel !== o.botDm ? findSecret(text) : undefined
  if (secret) return { refused: `this looks like a ${secret}, and a thread is seen by others. Send it in the DM with Kage instead` }
  try {
    const r = await o.post(safeReply(text), at && kind && { ...at, kind })
    log('say', r.channel)
    return { ok: true, ...r }
  } catch (e) { return { refused: `Slack refused the post: ${(e as { data?: { error?: string } }).data?.error ?? (e as Error).message}` } }
}

export function ownerCommands(o: Options) {
  return {
    status: () => status(o),
    tell: (key: string, text: string, where: TypedIn, files?: string[], more?: Omit<More, 'files'>) => tell(o, key, text, where, { ...files && { files }, ...more }),
    start: (text: string, quote?: string, onComputer?: true, where?: TypedIn) => start(o, text, quote, onComputer, where),
    relay: (action: string, key?: string) => relay(o, action, key),
    say: (text: string, at?: { channel: string; thread_ts: string }) => say(o, text, at),
  }
}
