import { phoneOfJid } from '../core/owner-profile.ts'
import { mkdirSync } from 'node:fs'
import { log, logRef } from '../runtime/log.ts'
import { DEFAULT_MODEL } from '../core/config.ts'
import { claudeOnce, emptyRoom } from '../runtime/claude-once.ts'
import { listen } from './webhook.ts'
import { wahaHandler } from './whatsapp-webhook.ts'
import type { Inbox, Saved } from '../runtime/store.ts'
import { findSecret, guardVerdict } from '../core/outbound.ts'
import type { Job } from '../runtime/jobs.ts'
import { bridgeAlert, decideWhatsApp, fromWaha, guardPrompt, historyLines, mayWriteIn, standInPrompt, waChatWords, waOutgoing, waTaskContent, whatsappSaid, type Arming, type BridgeSeen, type WahaPayload, type WahaRow, type WaLine, ownerNote, ownerAnswer, waSentAt, waTooOld, withMedia } from '../core/whatsapp.ts'
import { noteTag, stopAnswering, takeOver, type Tag } from './whatsapp-takeover.ts'
import { chatTurns } from '../core/whatsapp-turns.ts'
import { ownerLines, ownerNotice } from '../core/messages.ts'
import { oneLine } from '../core/text.ts'

export const wahaUrl = (set?: string | null) => set || 'http://127.0.0.1:3198'

type WaTask = { chat: string; place: string; content: string; said: string; source?: string }
const ARM_MS = 60 * 60_000
const FAILURE_TOLD_EVERY_MS = 60 * 60_000
const CAUGHT_UP_TO = 'whatsapp-heard-up-to'
const OVERLAP_MS = 5 * 60_000
const OLDEST_MS = 6 * 86_400_000
const PAGE = 100
const PAGES = 20
const API_MS = 5_000
const SEND_MS = 60_000
const UNTOLD = 'whatsapp-missed'
const FAILING = 'whatsapp-catch-up-failing'
const FAILS_BEFORE_SAYING = 3

type Untold = { items: { id: string; sent: number; text: string }[]; more: boolean }
type Failing = { times: number; said: boolean }

type Options = { hearsTaskEnds: boolean; ownerSpoke?: (at: number) => void; ownerAnswer?: (a: { code: string; behavior: 'allow' | 'deny' }) => void; dir: string; name: string; owner: string; waha: Record<string, string>; whatsapp: { wahaUrl?: string | null; model?: string | null; hookHost?: string | null; hookPort?: number }; memory: string; inbox: Inbox; saved: Saved; onTask: (t: WaTask) => void; notify: (text: string) => Promise<boolean> }
type Chats = {
  o: Options; url: string; model: string; room: string
  armed: Map<string, Arming>; tags: Map<string, Tag>; busy: Map<string, boolean>; turns: ReturnType<typeof chatTurns>; failureTold: Map<string, number>; tagged: Map<string, { name?: string; ask: string }>
}

export function startWhatsApp(o: Options) {
  const HMAC = o.waha.WHATSAPP_HOOK_HMAC_KEY
  if (!HMAC) throw new Error('secrets.json waha has no WHATSAPP_HOOK_HMAC_KEY: the webhook would have no secret')
  const ch: Chats = { o, url: wahaUrl(o.whatsapp.wahaUrl), model: o.whatsapp.model || DEFAULT_MODEL, room: emptyRoom(o.dir), armed: new Map(), tags: new Map(), busy: new Map(), failureTold: new Map(), tagged: new Map(), turns: chatTurns({ maxMs: ARM_MS, now: Date.now, answer: chat => void standIn(ch, chat) }) }
  mkdirSync(o.memory, { recursive: true, mode: 0o700 })
  const HOST = o.whatsapp.hookHost || '127.0.0.1'
  const PORT = o.whatsapp.hookPort || 3199
  const hook = listen(wahaHandler(HMAC, o.inbox, (p, source) => run(ch, p, source)), PORT, HOST)
  void hook.listening.then(() => log(`whatsapp on: listening on ${HOST}:${PORT}`), e => log('whatsapp could not listen', e))
  return {
    send: (key: string, text: string) => sendForTask(ch, key.slice('wa:'.length), text),
    chatWords: (chat: string) => chatWords(ch, chat),
    takeOver: (chat: string) => takeOver(ch, chat, ARM_MS, () => o.notify(ownerLines.whatsappTakenOver(chatWords(ch, chat)))),
    stopAnswering: (chat: string) => stopAnswering(ch, chat),
    taskOver: (chat: string, source: string) => taskOver(ch, chat, source),
    replay: async (source: string, payload: string) => run(ch, JSON.parse(payload) as WahaPayload, source, true),
    catchUp: () => catchUp(ch),
    close: hook.close,
  }
}

const run = (ch: Chats, p: WahaPayload, source?: string, replayed = false, caughtUp = false) =>
  onEvent(ch, p, replayed, source, caughtUp).then(() => { if (source) ch.o.inbox.handled(source) }, err => log('whatsapp event failed', err))

const untold = (ch: Chats) => (ch.o.saved.load(UNTOLD) as Untold | undefined) ?? { items: [], more: false }

function keepForNotice(ch: Chats, missed: WahaPayload[], more = false) {
  const was = untold(ch)
  const added = missed.filter(p => !was.items.some(i => i.id === p.id))
    .map(p => ({ id: p.id ?? '', sent: waSentAt(p, Date.now()), text: oneLine(p.body ?? '').replace(new RegExp(`@${ch.o.name}[,:!?]?\\s*`, 'i'), '').slice(0, 100) }))
  ch.o.saved.save(UNTOLD, { items: [...was.items, ...added], more: was.more || more })
}

async function tellMissed(ch: Chats) {
  const { items, more } = untold(ch)
  if (!items.length && !more) return
  const text = ownerLines.whatsappMissed(items.toSorted((a, b) => a.sent - b.sent).map(i => ({ hours: Math.round((Date.now() - i.sent) / 3_600_000), text: i.text })), more)
  if (!(await ch.o.notify(text))) return
  const rest = untold(ch).items.filter(i => !items.some(told => told.id === i.id))
  ch.o.saved.save(UNTOLD, rest.length ? { items: rest, more: false } : undefined)
}

async function sentByOwnerSince(ch: Chats, since: number) {
  const rows: WahaPayload[] = []
  for (let page = 0; page < PAGES; page++) {
    const got = await api(ch, `/api/default/chats/all/messages?limit=${PAGE}&offset=${page * PAGE}&downloadMedia=false&filter.fromMe=true&filter.timestamp.gte=${since}`) as WahaPayload[]
    rows.push(...got)
    if (got.length < PAGE) return { rows, more: false }
  }
  return { rows, more: true }
}

async function catchUp(ch: Chats) {
  try {
    await readMissed(ch)
    ch.o.saved.save(FAILING, undefined)
  } catch (e) {
    await countFailedRead(ch)
    throw e
  } finally { await tellMissed(ch) }
}

async function countFailedRead(ch: Chats) {
  const was = (ch.o.saved.load(FAILING) as Failing | undefined) ?? { times: 0, said: false }
  const times = was.times + 1
  const said = was.said || times >= FAILS_BEFORE_SAYING && await ch.o.notify(ownerLines.whatsappReadBlocked())
  ch.o.saved.save(FAILING, { times, said })
}

async function readMissed(ch: Chats) {
  const { o } = ch
  const mark = o.saved.load(CAUGHT_UP_TO), started = Date.now()
  if (typeof mark === 'number') {
    const from = mark - OVERLAP_MS, oldest = started - OLDEST_MS, since = Math.floor(Math.max(from, oldest) / 1000)
    const { rows, more } = await sentByOwnerSince(ch, since)
    for (const p of rows.sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0))) {
      if (!p.id || !((p.timestamp ?? 0) >= since) || decideWhatsApp(fromWaha(p), ch.armed, o.name, started).kind !== 'owner-task') continue
      const source = `wa:${p.id}`
      if (o.inbox.has(source)) continue
      if (waTooOld(p, started)) {
        keepForNotice(ch, [p])
        o.inbox.take(source, 'whatsapp', null)
      } else if (o.inbox.take(source, 'whatsapp', JSON.stringify(p))) await run(ch, p, source, true, true)
    }
    if (more || from < oldest) keepForNotice(ch, [], true)
  }
  o.saved.save(CAUGHT_UP_TO, started)
}

async function api(ch: Chats, path: string, init?: RequestInit) {
  const r = await fetch(ch.url + path, { signal: AbortSignal.timeout(API_MS), ...init, headers: { 'X-Api-Key': ch.o.waha.WAHA_API_KEY!, 'Content-Type': 'application/json' } })
  if (!r.ok) throw new Error(`WAHA ${path.replace(/\/chats\/(?!all\/)[^/]+/, '/chats/<chat>')} ${r.status}`)
  return r.json() as Promise<any>
}

async function history(ch: Chats, chat: string): Promise<WaLine[]> {
  return historyLines(await api(ch, `/api/default/chats/${encodeURIComponent(chat)}/messages?limit=50&downloadMedia=false`) as WahaRow[])
}

function taskOver({ tags, turns }: Chats, chat: string, source: string) {
  const tag = tags.get(chat)
  if (tag?.source === source) tag.open = false
  turns.over(chat, source)
}

const chatWords = ({ tagged }: Chats, chat: string) => waChatWords(tagged.get(chat)?.name, tagged.get(chat)?.ask)

async function noteTagged(ch: Chats, chat: string, ask: string) {
  const known = { ...ch.tagged.get(chat), ask }
  ch.tagged.set(chat, known)
  try {
    const rows = await api(ch, `/api/default/chats/overview?limit=1&ids=${encodeURIComponent(chat)}`) as { id?: string; name?: string | null }[]
    const name = Array.isArray(rows) ? rows.find(r => r.id === chat)?.name : undefined
    if (name) known.name = name
  } catch (e) { log('whatsapp chat name not read in', logRef(chat), e) }
}

function hold(ch: Chats, chat: string, why: string, text: string) {
  log('whatsapp message held in', logRef(chat))
  void ch.o.notify(ownerLines.whatsappHeld(chatWords(ch, chat), why, text))
  return 'held' as const
}

async function send(ch: Chats, chat: string, text: string, standIn?: { hist: WaLine[]; stillAsked: () => boolean }) {
  const { o } = ch
  if (!mayWriteIn(chat)) return hold(ch, chat, 'I never write in a channel or a broadcast list', text)
  if (standIn && !standIn.stillAsked()) return 'dropped'
  const brief = ch.tags.get(chat)?.ask ?? ''
  const { system, prompt } = guardPrompt(brief, standIn?.hist ?? await history(ch, chat).catch(() => []), text, o.owner)
  const verdict = findSecret(text) ? { send: false, reason: 'looks like a key or secret' } : guardVerdict(await claudeOnce({ model: ch.model, system, prompt, cwd: ch.room, tools: '' }))
  if (standIn && !standIn.stillAsked()) return 'dropped'
  if (!verdict.send) {
    return hold(ch, chat, verdict.reason, text)
  }
  await api(ch, '/api/sendText', { method: 'POST', signal: AbortSignal.timeout(SEND_MS), body: JSON.stringify({ session: 'default', chatId: chat, text: waOutgoing(text, `${o.name[0]!.toUpperCase()}${o.name.slice(1)}`) }) })
  log(`whatsapp ${standIn ? 'stand-in' : 'reply'} sent in`, logRef(chat))
  return 'sent'
}

async function sendForTask(ch: Chats, chat: string, text: string) {
  const done = ch.turns.sending(chat)
  let result
  try { result = await send(ch, chat, text) } finally { done(result === 'sent') }
}

async function standIn(ch: Chats, chat: string) {
  const { o, busy, armed } = ch
  if (busy.get(chat) !== undefined) { busy.set(chat, true); return }
  busy.set(chat, false)
  try {
    do {
      busy.set(chat, false)
      const a = armed.get(chat)
      if (!a || a.until <= Date.now() || ch.turns.mustWait(chat)) break
      const hist = await history(ch, chat)
      const { system, prompt } = standInPrompt(ch.tags.get(chat)?.ask ?? '', hist, o.name, o.owner)
      const text = await claudeOnce({ model: ch.model, system, prompt, cwd: o.memory, tools: 'Read,Grep,Glob' })
      const stillAsked = () => armed.get(chat) === a && a.until > Date.now()
      if (!text) continue
      if (stillAsked()) a.replies++
      if (await send(ch, chat, text, { hist, stillAsked }) !== 'dropped') continue
      log('whatsapp stand-in dropped in', logRef(chat))
      if (armed.has(chat)) busy.set(chat, true)
    } while (busy.get(chat))
  } catch (e) {
    log('whatsapp stand-in failed in', logRef(chat), e)
    if (armed.has(chat)) await tellStandInFailed(ch, chat, e)
  } finally { busy.delete(chat) }
}

async function tellStandInFailed(ch: Chats, chat: string, e: unknown) {
  const { o, failureTold } = ch
  const now = Date.now()
  if (now - (failureTold.get(chat) ?? -Infinity) < FAILURE_TOLD_EVERY_MS) return
  if (await o.notify(ownerLines.whatsappStandInFailed(chatWords(ch, chat), e)).catch(() => false)) failureTold.set(chat, now)
}

async function onEvent(ch: Chats, p: WahaPayload, replayed: boolean, source?: string, caughtUp = false) {
  const { o, armed } = ch
  const m = fromWaha(p)
  if (!m.chat) return
  const late = !replayed && waTooOld(p, Date.now())
  if (m.fromMe && !m.viaApi && !replayed && m.text) o.ownerSpoke?.(waSentAt(p, Date.now()))
  if (o.ownerAnswer && ownerAnswer(m, [m.chat, ...m.to ? [m.to] : []])) {
    const me = await api(ch, '/api/sessions/default/me').then(r => r as { id?: string; lid?: string } | null, () => null)
    const a = ownerAnswer(m, [me?.id, me?.lid].filter((x): x is string => !!x))
    if (a) {
      if (late) keepForNotice(ch, [p])
      else if (!replayed) o.ownerAnswer(a)
      return
    }
  }
  const action = decideWhatsApp(m, armed, o.name, Date.now())
  if (action.kind === 'disarm' || m.fromMe && !m.viaApi && !m.edited && action.kind === 'ignore') ch.tags.delete(m.chat)
  if (action.kind === 'ignore' && !m.fromMe && !late && ch.tags.has(m.chat)) ch.turns.mustWait(m.chat)
  if (action.kind === 'ignore') return
  log('whatsapp', action.kind, logRef(m.chat))
  if (action.kind === 'disarm') { armed.delete(action.chat); return }
  if (late) { if (action.kind === 'owner-task') keepForNotice(ch, [p]); return }
  if (action.kind === 'stand-in') { void standIn(ch, action.chat); return }
  if (!replayed && action.oneToOne) noteTag(ch, action.chat, { ask: action.text, source: source ?? '', open: true })
  if (o.hearsTaskEnds) ch.turns.started(action.chat, source ?? '')
  void noteTagged(ch, action.chat, action.text)
  const place = `WhatsApp chat ${logRef(action.chat)}`
  const hist = await history(ch, action.chat).catch(e => { log('whatsapp chat could not be read in', logRef(action.chat), e); return undefined })
  const sent = caughtUp ? `(Sent at ${new Date(waSentAt(p, Date.now())).toISOString()}, while Kage was not connected. Check it still applies before you change anything.)\n` : ''
  o.onTask({ chat: action.chat, place, content: sent + waTaskContent(withMedia(action.text, m.media), place, action.chat, hist, o.name, o.owner), said: whatsappSaid(m.text, o.name), ...(source && { source }) })
}

export async function wahaSelf(url: string, key: string): Promise<string | undefined> {
  try {
    const r = await fetch(`${url}/api/sessions/default/me`, { headers: { 'X-Api-Key': key }, signal: AbortSignal.timeout(5_000) })
    return ((await r.json()) as { id?: string } | null)?.id
  } catch { return undefined }
}

export function wahaToOwner(url: string, key: string, title: string, name: string): (text: string) => Promise<boolean> {
  const call = (path: string, init?: RequestInit) => fetch(url + path, { signal: AbortSignal.timeout(API_MS), ...init, headers: { 'X-Api-Key': key, 'Content-Type': 'application/json' } })
  return async text => {
    const note = ownerNote(text, name)
    if (!note) return false
    try {
      const me = ((await (await call('/api/sessions/default/me')).json()) as { id?: string } | null)?.id
      if (!me) return false
      const { ok } = await call('/api/sendText', { method: 'POST', signal: AbortSignal.timeout(SEND_MS), body: JSON.stringify({ session: 'default', chatId: me, text: waOutgoing(note, title) }) })
      if (ok) log('whatsapp owner note sent')
      return ok
    } catch (e) { log('whatsapp owner note failed', e); return false }
  }
}

export async function wahaSeen(url: string, key: string, ms = 5_000): Promise<BridgeSeen> {
  const get = (path: string) => fetch(url + path, { headers: { 'X-Api-Key': key }, signal: AbortSignal.timeout(ms) })
  try {
    const ping = await get('/ping')
    if (!ping.ok) return { reached: true, code: ping.status }
    const r = await get('/api/sessions/default')
    if (!r.ok) return { reached: true, code: r.status }
    return { reached: true, code: r.status, status: ((await r.json()) as { status?: string }).status }
  } catch { return { reached: false } }
}

const DOWN = 'whatsapp-bridge-down'
export function bridgeClock(o: { on: boolean; minutes?: number; look: () => Promise<BridgeSeen>; at: { url: string; qr: string }; state: { load(name: string): unknown; save(name: string, value: unknown): void }; notify: (text: string) => Promise<boolean>; heard?: () => Promise<void> }): Job[] {
  if (!o.on) { for (const name of [DOWN, CAUGHT_UP_TO, FAILING, UNTOLD]) o.state.save(name, undefined); return [] }
  if (o.state.load(DOWN) === true) log('whatsapp bridge down, as it was before the hub started')
  let starting = false
  return [{ name: 'whatsapp bridge', every: (o.minutes || 5) * 60_000, run: async () => {
    const seen = await o.look()
    const r = bridgeAlert({ down: o.state.load(DOWN) === true, starting }, seen, o.at)
    if (r.dm) {
      log(`whatsapp bridge ${r.down ? 'down' : 'back'}`)
      if (!(await o.notify(ownerNotice(r.down ? 'whatsappDown' : 'whatsappBack', r.dm)))) return
    }
    starting = r.starting
    o.state.save(DOWN, r.down || undefined)
    if (seen.reached && seen.status === 'WORKING') await o.heard?.()
  } }]
}

export async function wahaOwnerPhone(url: string, key: string): Promise<string | undefined> {
  try {
    const r = await fetch(`${url}/api/sessions/default/me`, { headers: { 'X-Api-Key': key }, signal: AbortSignal.timeout(5_000) })
    return phoneOfJid(((await r.json()) as { id?: string } | null)?.id)
  } catch (e) { log('whatsapp own number not read', e); return undefined }
}
