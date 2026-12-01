import { counted, decide, sendsTo, threadKey, type Limits, type Mode } from './decide.ts'
import { replyRequests, type GraphRequest } from './graph.ts'
import type { MetaEvent } from './meta.ts'
import { chatMessages, checkAnswer, guardMessages, guardVerdict, type Answer, type ChatMessage, type Label, type Lead, type Line, type Pack } from './prompt.ts'
import type { Store } from './store.ts'

export type Settings = {
  brand: string; mode: Mode; ourAppId: string; team: string[]; limits: Limits
  maxChars: number; historyLines: number; publicCommentLine: string
  fallbackReply: string; writer: 'model' | 'kage'; holdMinutes: number
}
export type SinkLead = { source: 'meta'; channel: MetaEvent['channel']; user: string; name?: string; adId?: string; postId?: string; label: Label; lead: Lead; at: number }
export type Deps = {
  store: Store; now: () => number; settings: Settings
  read: () => { job: string; pack: Pack }
  model: (messages: ChatMessage[], json: boolean) => Promise<string>
  send: (r: GraphRequest) => Promise<void>
  sink?: (l: SinkLead) => Promise<void>
  missed: (question: string) => void
}

const sinkable = (label: Label, lead: Lead) => label !== 'needs_info' && label !== 'not_a_fit' && !!(lead.email || lead.phone)

function turn(d: Deps, ev: MetaEvent, key: string, start: number) {
  const s = d.settings
  const done = (outcome: string, label?: Label) => {
    d.store.event({ at: start, key, kind: ev.kind, outcome, ...(label ? { label } : {}), ms: d.now() - start })
    return outcome
  }
  const personAnswered = () => (d.store.thread(key)?.humanAt ?? -Infinity) >= start
  const say = async (text: string) => {
    for (const r of replyRequests(ev, text, s.publicCommentLine)) await d.send(r)
    d.store.addLine(key, d.now(), 'bot', text)
    d.store.saveThread(key, counted(d.store.thread(key), start))
  }
  const fallback = async (why: string) => {
    if (!s.fallbackReply || !sendsTo(s.mode, ev.user, s.team)) return why
    if (personAnswered()) return 'human_took_over'
    try { await say(s.fallbackReply) } catch { return `${why}_failed_send` }
    return `${why}_fallback`
  }
  const sink = async (a: Answer) => {
    if (!d.sink || !sinkable(a.label, a.lead) || !d.store.firstTime(`sink:${key}`, start)) return true
    const name = ev.kind === 'comment' ? ev.name : undefined, adId = ev.kind === 'message' ? ev.adId : undefined
    const postId = ev.kind === 'comment' ? ev.postId : undefined
    try { await d.sink({ source: 'meta', channel: ev.channel, user: ev.user, ...(name ? { name } : {}), ...(adId ? { adId } : {}), ...(postId ? { postId } : {}), label: a.label, lead: a.lead, at: start }); return true } catch { d.store.forget(`sink:${key}`); return false }
  }
  const deliver = async (a: Answer) => {
    if (personAnswered()) return done('human_took_over', a.label)
    if (!sendsTo(s.mode, ev.user, s.team)) { d.store.addLine(key, d.now(), 'draft', `[${a.label}] ${a.reply}`); return done('drafted', a.label) }
    try { await say(a.reply) } catch { return done('failed_send', a.label) }
    return done(await sink(a) ? 'sent' : 'sent_sink_failed', a.label)
  }
  return { done, fallback, deliver }
}

export async function handle(ev: MetaEvent, d: Deps, newerWaiting = false): Promise<string> {
  const start = d.now(), s = d.settings, key = threadKey(ev)
  const { done, fallback, deliver } = turn(d, ev, key, start)
  if (s.mode === 'off' && ev.kind !== 'echo') return 'off'
  if (!d.store.firstTime(ev.id, start)) return 'repeat'
  const t = d.store.thread(key)
  const decision = decide(ev, t, start, s.ourAppId, s.limits)
  if (decision.act === 'human') {
    d.store.saveThread(key, { day: t?.day ?? new Date(start).toISOString().slice(0, 10), repliesToday: t?.repliesToday ?? 0, humanAt: start })
    d.store.addLine(key, start, 'person', '[a person answered in the Meta inbox]')
    return done('human')
  }
  if (ev.kind === 'echo') return done('our_echo')
  d.store.addLine(key, start, 'lead', ev.text)
  if (decision.act === 'skip') return done(decision.why)
  if (newerWaiting) return done('superseded')
  if (s.writer === 'kage') { d.store.park(key, ev, start); return done('waiting') }

  const { job, pack } = d.read()
  const history = d.store.history(key, s.historyLines)
  let raw: string
  try { raw = await d.model(chatMessages(s.brand, job, pack, history), true) } catch { return done(await fallback('failed_model')) }
  const checked = checkAnswer(raw, pack, s.maxChars)
  if (!checked.ok) { d.store.addLine(key, d.now(), 'draft', `[held by check: ${checked.why}] ${raw.slice(0, 500)}`); return done(await fallback('held_check')) }
  const a = checked.answer
  if (a.missed) d.missed(a.missed)
  let verdict
  try { verdict = guardVerdict(await d.model(guardMessages(s.brand, job, pack, history, a.reply), false)) } catch { return done(await fallback('failed_guard'), a.label) }
  if (!verdict.send) { d.store.addLine(key, d.now(), 'draft', `[held by guard: ${verdict.reason}] ${a.reply}`); return done(await fallback('held_guard'), a.label) }
  return deliver(a)
}

type WaitingChat = { thread: string; channel: MetaEvent['channel']; since: number; name?: string; adId?: string; lines: Line[] }

export function waitingChats(d: Deps): { system: string; chats: WaitingChat[] } {
  const { job, pack } = d.read()
  const system = chatMessages(d.settings.brand, job, pack, [])[0]!.content
  return { system, chats: d.store.waiting().map(({ key, since, ev }) => ({
    thread: key, channel: ev.channel, since,
    ...(ev.kind === 'comment' && ev.name ? { name: ev.name } : {}), ...(ev.kind === 'message' && ev.adId ? { adId: ev.adId } : {}),
    lines: d.store.history(key, d.settings.historyLines),
  })) }
}

export async function answerWaiting(d: Deps, key: string, answer: unknown): Promise<string> {
  const w = d.store.waiting().find(x => x.key === key)
  if (!w) return 'not_waiting'
  const checked = checkAnswer(JSON.stringify(answer ?? {}), d.read().pack, d.settings.maxChars)
  if (!checked.ok) return `held_check: ${checked.why}`
  if (checked.answer.missed) d.missed(checked.answer.missed)
  d.store.unpark(key)
  const outcome = await turn(d, w.ev, key, w.since).deliver(checked.answer)
  if (outcome === 'failed_send') d.store.repark(key, w.ev, w.since)
  return outcome
}

const META_REPLY_WINDOW_MS = 24 * 3_600_000

export async function holdLate(d: Deps): Promise<void> {
  for (const { key } of d.store.waiting()) {
    const w = d.store.waiting().find(x => x.key === key)
    if (!w) continue
    const age = d.now() - w.since
    if (age >= META_REPLY_WINDOW_MS) { d.store.unpark(key); turn(d, w.ev, key, w.since).done('kage_expired'); continue }
    if (w.held || age < d.settings.holdMinutes * 60_000) continue
    d.store.markHeld(key)
    const { done, fallback } = turn(d, w.ev, key, w.since)
    done(await fallback('kage_late'))
  }
}
