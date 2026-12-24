import { execFile } from 'node:child_process'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { log } from '../runtime/log.ts'
import { selfReview } from '../core/ledgers.ts'
import { chatText, DREAM_KEY, dreamDue, dreamTask, openFlags, stalledResults, threadsSince, workResultLines, type Dismissal, type DreamLimits, type DreamSend, type Trend, type WorkResult } from '../core/dream.ts'
import { applyLessons, writeNote } from '../runtime/dream-lessons.ts'
import { MAIN_CHAT } from '../core/conversations.ts'
import { appPromiseRow, knownAppPromise, checkPromises, promiseRow, type OwnerPromise } from '../core/promises.ts'
import { ownerMessages, ownerText, plain } from '../core/owner-words.ts'
import { checkReplies, REPLIES_NOTE, repliesNote, replyRow, type ReplyPattern } from '../core/reply-patterns.ts'
import { dreamInput, dreamsDue, kageletDreamTask } from '../core/kagelets/memory.ts'
import { kageletRows } from '../core/kagelets/kagelet.ts'
import type { Conversation, Lane } from '../core/conversations.ts'
import type { Task } from '../core/task.ts'
import { readKagelets } from '../runtime/kagelets/files.ts'
import type { kageletMemory } from '../runtime/kagelets/memory.ts'
import type { Ledgers } from '../runtime/ledger.ts'
import { listMemory } from '../runtime/memory-listing.ts'
import { snapshotMemory } from '../runtime/memory-snapshot.ts'
import { personLines } from '../runtime/transcript-tail.ts'
import { canPushToKage } from '../runtime/repo-access.ts'
import type { Store } from '../runtime/store.ts'
import { taskAsOther, taskAsOwner } from '../core/gate.ts'

const readFile = (f: string) => { try { return readFileSync(f, 'utf8') } catch { return '' } }
const DAY = 24 * 3600_000

type Options = {
  dir: string; code: string; title: string; botDm: string
  mem: { own: string; owner: string }; project: string
  kagelets: string; kmem: ReturnType<typeof kageletMemory>; hasSdk: boolean
  store: Store; ledgers: Ledgers; placeOf: (key: string) => string
  paused: () => boolean; quiet: (now: number) => boolean; off?: (now: number) => boolean | undefined
  deliver: (c: Conversation, task: Task, place: string, lane: Lane) => string | undefined
  toSession: (key: string, task: Task) => string | undefined
  startFresh?: (key: string) => void
  limits: () => DreamLimits
  trends?: () => (Omit<Trend, 'place'> & { key: string })[]
  workResults?: (links: { key: string; ref: string }[], since: string) => Promise<(Omit<WorkResult, 'place'> & { key: string })[]>
}
type Dreams = { o: Options; dreamt: string; ownsRepo: Promise<boolean> }

const KDREAMT = 'kagelet-dream-last', THREADS = 'dream-threads', SPENT = 'dream-kept'
const lastDay = (o: Options, now: number) => [new Date(now - DAY), new Date(now)].flatMap(t => o.ledgers.events(t.toISOString().slice(0, 10)))

const LINKS_DAYS = 30, LINKS_MAX = 30

async function linkedWork(o: Options, since: string, now: number): Promise<string[]> {
  if (!o.workResults) return []
  const cutoff = now - LINKS_DAYS * DAY, seen = new Set<string>()
  const links = o.ledgers.text('issue-links').split('\n').flatMap(line => {
    const [at, key, ref] = line.split('\t')
    if (!at || !key || !ref || !(Date.parse(at) >= cutoff) || seen.has(`${key} ${ref}`)) return []
    seen.add(`${key} ${ref}`)
    return [{ key, ref }]
  }).slice(-LINKS_MAX)
  return links.length ? workResultLines((await o.workResults(links, since)).map(r => ({ ...r, place: o.placeOf(r.key) }))) : []
}

const linkedWorkOrNone = (o: Options, since: string, now: number) => linkedWork(o, since, now).catch((e: unknown) => { log('dream could not read linked work', e); return [] })

async function dream(d: Dreams, now: number) {
  const { o } = d
  const last = Number(readFile(d.dreamt).trim()) || undefined
  if (o.paused() || !dreamDue(now, last, o.quiet(now), o.off?.(now))) return
  const snap = snapshotMemory(o.mem.own, now)
  const since = Math.max(last ?? 0, now - DAY)
  const file = (id: string) => `${o.project}/${id}.jsonl`
  const moved = threadsSince(o.store.sessions(), id => { try { return statSync(file(id)).mtimeMs } catch { return undefined } }, since)
  o.store.save(THREADS, moved.map(t => t.key))
  o.store.save(SPENT, { new: 0, outdated: 0 })
  const threads = moved.map(t => ({ place: o.placeOf(t.key), file: file(t.id), key: t.key }))
  const iso = new Date(since).toISOString()
  const mistakes = selfReview(o.ledgers.text('waiting', iso), lastDay(o, now), iso, o.placeOf)
  const c: Conversation = { connector: 'slack', chat: o.botDm, kind: 'dm', agentDm: true }
  const task = taskAsOwner({
    content: dreamTask(o.mem, threads, iso, { dir: `${o.code}/skills`, pr: await d.ownsRepo }, mistakes, o.hasSdk, { own: listMemory(o.mem.own, true), owner: listMemory(o.mem.owner, false) }, openFlags(o.ledgers.text('flags')), [...stalledResults((o.trends?.() ?? []).map(t => ({ ...t, place: o.placeOf(t.key) })), now), ...await linkedWorkOrNone(o, iso, now)]),
    meta: { channel: o.botDm, thread_ts: '', place: `DM with ${o.title} (dream)`, permalink: '' },
    origin: { channel: o.botDm, ts: '' },
    scheduled: true,
  })
  log('dream starts, memory saved to', snap)
  o.startFresh?.(DREAM_KEY)
  if (o.deliver(c, task, task.meta.place, 'side-dream') !== 'failed') writeFileSync(d.dreamt, String(now), { mode: 0o600 })
}

const kept = (what: string, items: { why?: string; label: string }[]) => {
  const ok = items.filter(x => !x.why), no = items.filter(x => x.why)
  return [`${what} kept ${ok.length}${ok.length ? `: ${ok.map(x => x.label).join('; ')}` : ''}`, ...no.length ? [`${what} dropped ${no.length}: ${no.map(x => `${x.label} (${x.why})`).join('; ')}`] : []]
}

function keepOwnerWords(o: Options, promises: OwnerPromise[], replies: ReplyPattern[]): string[] {
  if (!promises.length && !replies.length) return []
  const sessions = o.store.sessions(), keys = (o.store.load(THREADS) ?? []) as string[]
  const owner: Record<string, string> = Object.create(null)
  let main: ReturnType<typeof ownerMessages> = []
  for (const key of keys) {
    if (!sessions[key]) continue
    const lines = personLines(`${o.project}/${sessions[key]}.jsonl`)
    if (key !== MAIN_CHAT) owner[key] = ownerText(lines)
    else {
      main = ownerMessages(lines)
      owner[key] = main.map(m => m.text).join('\n')
    }
  }
  const matches = (x: OwnerPromise) => main.filter(m => plain(m.text).includes(plain(x.quote)))
  const privateChat = (x: OwnerPromise) => x.key.startsWith('mac:') || x.key === MAIN_CHAT && matches(x).some(m => m.app)
  promises = promises.filter(x => x.key !== MAIN_CHAT || matches(x).length > 0)
  const label = (x: OwnerPromise) => privateChat(x) ? 'private app reminder' : x.what
  const p = checkPromises(promises, owner, { today: new Date().toISOString().slice(0, 10), known: o.ledgers.text('promises') })
  for (const x of p.kept) {
    if (knownAppPromise(o.ledgers.text('promises'), x)) continue
    o.ledgers.add('promises', privateChat(x) ? appPromiseRow(x) : promiseRow(x))
  }
  const r = checkReplies(replies, owner, o.ledgers.text('reply-patterns'))
  for (const x of r.kept) o.ledgers.add('reply-patterns', replyRow(x))
  if (r.kept.length) writeNote(o.mem.own, REPLIES_NOTE, repliesNote(o.ledgers.text('reply-patterns')), 'how the owner answers teammates, from their own words')
  return [
    ...promises.length ? kept('promises', [...p.kept.map(x => ({ label: `${label(x)} (${x.due})` })), ...p.dropped.map(d => ({ label: label(d.promise), why: d.why }))]) : [],
    ...replies.length ? kept('replies', [...r.kept.map(x => ({ label: x.asked })), ...r.dropped.map(d => ({ label: d.reply.asked, why: d.why }))]) : [],
  ]
}

function lessons(o: Options, { lessons, dismiss = [], promises = [], replies = [] }: DreamSend) {
  const sessions = o.store.sessions(), flags = openFlags(o.ledgers.text('flags'))
  const keys = [...new Set([...(o.store.load(THREADS) ?? []) as string[], ...flags.map(f => f.key)])]
  const chats = Object.fromEntries(keys.flatMap(k => sessions[k] ? [[k, chatText(personLines(`${o.project}/${sessions[k]}.jsonl`))]] : []))
  const lim = o.limits(), spent = (o.store.load(SPENT) ?? { new: 0, outdated: 0 }) as { new: number; outdated: number }
  const r = applyLessons({ dir: o.mem.own, chats, lessons, limits: { ...lim, maxNew: Math.max(0, lim.maxNew - spent.new), maxOutdated: Math.max(0, lim.maxOutdated - spent.outdated) }, now: Date.now(), flags })
  o.store.save(SPENT, { new: spent.new + r.kept.new, outdated: spent.outdated + r.kept.outdated })
  const closed = new Set<string>()
  for (const l of r.done) {
    const f = flags.find(x => x.id === l.flag)
    if (f) { o.ledgers.add('flags', [f.id, l.file === f.note ? 'fixed' : 'merged', l.file]); closed.add(f.id) }
  }
  const stale: Dismissal[] = []
  for (const d of dismiss) {
    if (closed.has(d.flag) || !flags.some(f => f.id === d.flag)) { stale.push(d); continue }
    o.ledgers.add('flags', [d.flag, 'dismissed', d.reason])
    closed.add(d.flag)
  }
  const said = [r.said, ...stale.length ? [`not dismissed: ${stale.map(d => `${d.flag} is not open`).join('; ')}`] : [], ...keepOwnerWords(o, promises, replies)].join('\n')
  log('dream lessons', said.replace(/\n/g, '; '))
  return said
}

function kageletDreams(o: Options, now: number) {
  if (!o.hasSdk || o.paused()) return
  const rows = kageletRows(readKagelets(o.kagelets), { runs: o.ledgers.text('runs'), costs: '', now })
  const last = new Map(Object.entries((o.store.load(KDREAMT) ?? {}) as Record<string, number>))
  for (const name of dreamsDue(rows, new Map(rows.flatMap(r => r.lastRun ? [[r.name, r.lastRun] as const] : [])), last, now, o.quiet(now))) {
    const lane = rows.find(r => r.name === name)!.key!
    const conv = o.store.conversation(lane)
    if (!conv) continue
    const since = new Date(Math.max(last.get(name) ?? 0, now - DAY)).toISOString()
    const input = dreamInput(name, since, lastDay(o, now), o.ledgers.text('reports'))
    const key = lane.replace('#side-kagelet-', '#side-kdream-')
    o.store.seen(key, conv.conversation, `${name} (dream)`, now)
    const { chat, thread } = conv.conversation
    const task = taskAsOther({ scheduled: true, content: kageletDreamTask(name, o.kmem.notes(name), input.events, input.reports, since),
      meta: { channel: chat, thread_ts: thread ?? '', place: `${name} (dream)`, permalink: '' }, origin: { channel: chat, ts: '' } })
    log(`kagelet ${name} dreams`)
    if (o.toSession(key, task) !== 'failed') o.store.save(KDREAMT, { ...Object.fromEntries(last), [name]: now })
    return
  }
}

export function dreams(o: Options) {
  const d: Dreams = { o, dreamt: `${o.dir}/dream-sent`, ownsRepo: canPushToKage(args => new Promise((ok, no) => execFile('gh', args, { timeout: 15_000 }, (e, out) => e ? no(e) : ok(out)))) }
  return {
    dream: (now: number) => dream(d, now),
    lessons: (a: DreamSend) => lessons(o, a),
    kageletDreams: (now: number) => kageletDreams(o, now),
  }
}
