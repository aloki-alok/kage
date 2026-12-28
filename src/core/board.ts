import { startsLine, type Starts } from './boots.ts'
import { CRON_RECURRING_TTL, REPLY, cadence, lastDay, cronJobsFromTranscript, nextRun, promptPreview, type Schedule } from './cron.ts'
import { HEARD_BY_SIRI, PASSED_ON, TYPED_BY_OWNER } from './task.ts'
import { jobLane } from './conversations.ts'
import type { ThreadMetaTable } from './thread-meta.ts'
import { triggerLine, type JobState } from './tripwire.ts'

export type Live = {
  live: { key: string; state: 'busy' | 'asking' | 'starting' | 'watching' | 'quiet'; quietMs: number }[]
  waiting: string[]
  held: string[]
  max: number
  paused?: Pause
  limitCounts?: LimitCounts
}
export const refusedLine = (refused: string, terminal = false) => `Kage refused this: ${refused}.${terminal ? ' In your own terminal, that means owner.key is missing or changed since the hub started: run kage restart --cut-running.' : ''}`
export function boardAnswer(r: unknown): { live: Live } | { refused: string } | undefined {
  if (!r || typeof r !== 'object' || (r as { type?: unknown }).type !== 'board') return
  const { refused, live } = r as { refused?: unknown; live?: unknown }
  if (typeof refused === 'string') return { refused }
  return Array.isArray(live) ? { live: r as Live } : undefined
}
export type LimitCounts = { limitHits: number; held: number; replays: number; replayFailures: number }
export const limitLine = (c?: LimitCounts) =>
  c?.limitHits ? `Usage limit since the hub started: ${c.limitHits} hit${c.limitHits === 1 ? '' : 's'}, ${c.held} held, ${c.replays} replayed, ${c.replayFailures} replay${c.replayFailures === 1 ? '' : 's'} failed.` : undefined
type Pause = { until: number; held: number; draining?: true }
export function clockTime(at: number, now: number): string {
  const d = new Date(at)
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date(now).toDateString() ? time : `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'short' })} ${time}`
}
export const pauseLine = (p: Pause, now = Date.now()) => {
  const when = p.draining ? 'after it' : 'then'
  const held = p.held === 0 ? 'No message is held.' : p.held === 1 ? `1 message is held, and it runs ${when}.` : `${p.held} messages are held, and they run ${when}.`
  return p.draining ? `Stopping for a restart or a stop: new messages wait. ${held}` : `Paused by the usage limit until ${clockTime(p.until, now)}. ${held}`
}
type Known = { key: string; place: string; lastSeen: number; connector: string; topic?: string }
export type State = 'asking' | 'working' | 'starting' | 'watching' | 'queued' | 'held' | 'quiet' | 'closed'
export type Row = { key: string; place: string; connector: string; state: State; label: string; ageMs: number; next?: number; topic?: string }
export const FOLDED = '+ended'

const ASKER = new RegExp(String.raw`^(Task from [^:\n]{1,60}|${TYPED_BY_OWNER}|${PASSED_ON.slice(0, -2)}|Teammate task \([^)\n]{0,120}\)|Scheduled check[^:\n]{0,60}|[A-Z][^:\n]{0,40} task[^:\n]{0,60}):\s*`)
const PREAMBLE = /^(Scheduled run of job|Tripwire of job|This job started a new session|This thread grew long|Job \w+ woke)\b|^(Before|After|Context):|^<\//
const wordsOf = (text: string) => text.replace(ASKER, '').replace(HEARD_BY_SIRI, '').replace(/<@[A-Z0-9]+>/g, '').split(/\s+/).filter(Boolean).slice(0, 6)
export function topicOf(firstAsk: string): string | undefined {
  const lines = firstAsk.replace(/^<channel[^>]*>\s*/, '').split('\n').map(l => l.trim())
  const body = lines.find(l => l && !l.startsWith('>') && !PREAMBLE.test(l))
  const words = body ? wordsOf(body) : []
  if (words.length >= 3) return words.join(' ')
  const quoted = lines.flatMap(l => { const m = /^>\s*(?:\[[^\]]+\]\s*)?(.*)$/.exec(l); return m && m[1] ? [m[1]] : [] }).map(wordsOf).find(w => w.length >= 3)
  return quoted?.join(' ') ?? (words.length ? words.join(' ') : undefined)
}

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
const ORDER: State[] = ['asking', 'working', 'starting', 'watching', 'queued', 'held', 'quiet', 'closed']
const LABEL: Record<State, string> = { asking: 'asks you', working: 'working', starting: 'starting', watching: 'watching', queued: 'queued', held: 'in terminal', quiet: 'quiet', closed: 'closed' }
const FROM_HUB = { busy: 'working', asking: 'asking', starting: 'starting', watching: 'watching', quiet: 'quiet' } as const

function hubStates(live: Live | undefined) {
  const hub = new Map<string, { state: State; quietMs?: number }>()
  for (const l of live?.live ?? []) hub.set(l.key, { state: FROM_HUB[l.state], quietMs: l.quietMs })
  for (const k of live?.waiting ?? []) hub.set(k, { state: 'queued', quietMs: hub.get(k)?.quietMs })
  for (const k of live?.held ?? []) hub.set(k, { state: 'held', quietMs: hub.get(k)?.quietMs })
  return hub
}

export function threadRows(saved: { key: string; place: string; connector: string | null; lastSeen: number | null; topic?: string | null }[], live: Live, topicOf: (key: string) => string | undefined = () => undefined, meta: ThreadMetaTable = {}, previewOf: (key: string) => { preview: string; replyAt: number } | undefined = () => undefined, failedOf: (key: string) => boolean | undefined = () => undefined) {
  const hub = hubStates(live)
  return saved.map(({ key, place, connector, lastSeen, topic: stored }) => {
    const topic = stored ?? topicOf(key)
    const ageMs = hub.get(key)?.quietMs
    const preview = previewOf(key)
    return { key, place, connector: connector ?? 'slack', state: hub.get(key)?.state ?? 'closed', lastSeen, ...ageMs !== undefined && { ageMs }, ...topic && { topic }, ...preview, ...(failedOf(key) && { failed: true as const }), ...meta[key] }
  })
}

export function boardRows(known: Known[], live: Live | undefined, activity: Map<string, number>, next: Map<string, number>, now: number, showEnded = false): { rows: Row[] } {
  const hub = hubStates(live)
  const rows: Row[] = []
  for (const k of known) {
    const h = hub.get(k.key)
    const state = h?.state ?? 'closed'
    const ageMs = Math.max(0, h?.quietMs ?? now - Math.max(k.lastSeen, activity.get(k.key) ?? 0))
    const n = next.get(k.key)
    rows.push({ key: k.key, place: k.place, connector: k.connector, state, label: LABEL[state], ageMs, ...(n !== undefined && { next: n }), ...(k.topic && { topic: k.topic }) })
  }
  rows.sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.ageMs - b.ageMs)
  const old = rows.filter(r => r.state === 'closed' && r.ageMs > DAY)
  if (!old.length) return { rows }
  const fold: Row = { key: FOLDED, place: showEnded ? `fold ${old.length} ended` : `+${old.length} ended earlier`, connector: '', state: 'closed', label: showEnded ? '⏎ folds' : '⏎ lists', ageMs: old[0]!.ageMs }
  return { rows: [...showEnded ? rows : rows.filter(r => !old.includes(r)), fold] }
}

export const BUSY: State[] = ['asking', 'working', 'starting', 'queued', 'held']
export function liveThreadLines(rows: Row[], stepOf: (key: string) => string | undefined, max = 8): string[] {
  const busy = rows.filter(r => BUSY.includes(r.state))
  const lines = busy.slice(0, max).map(r => [r.label, r.place, r.topic, `${ago(r.ageMs)} ago`, r.state === 'asking' ? undefined : stepOf(r.key)].filter(Boolean).join(' · '))
  return busy.length > max ? [...lines, `+${busy.length - max} more in kage top`] : lines
}

export function ago(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m`
  return s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`
}

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export function whenLabel(t: number | undefined, now: number): string {
  if (t === undefined) return '-'
  const d = new Date(t)
  return d.toDateString() === new Date(now).toDateString() ? hhmm(d) : `${DAYS[d.getDay()]} ${hhmm(d)}`
}

const dayLabel = (at: number) => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

export function checkIssue(state: JobState | undefined, recurring: boolean) {
  if (state?.appRetry) {
    const { after, attempts } = state.appRetry
    if (recurring) return { kind: 'undelivered', message: 'App delivery failed. Will try at the next run.', attempts }
    return after ? { kind: 'retrying', message: 'App delivery failed. Retrying.', attempts, after }
      : { kind: 'undelivered', message: 'App delivery failed. Run the check again.', attempts }
  }
  if (state?.refused) return { kind: 'probe-refused', message: 'Probe stopped. Review its permissions and files.' }
  if (state?.fails) return { kind: 'probe-failed', message: 'Probe failed.', attempts: state.fails }
  if (state?.undelivered || state?.blocked) return { kind: 'undelivered', message: 'The check could not reach its chat.' }
  if (state?.pending) return { kind: 'notice-pending', message: 'A notice is waiting for delivery.' }
}

export function scheduleRows(active: Schedule[], pausedJobs: Schedule[], missing: ReadonlyMap<string, string[]>, placeOf: (key: string) => string, now: number, runningKeys?: ReadonlySet<string>, hide: (s: string) => string = s => s) {
  const jobs = [...active.map(job => ({ job, paused: false })), ...pausedJobs.map(job => ({ job, paused: true }))]
  return jobs.map(({ job, paused }) => {
    const next = paused || job.cron === REPLY ? undefined : nextRun(job.cron, new Date(now), 8 * DAY)
    const when = paused ? `${cadence(job.cron)}, paused (kage schedule resume ${job.id})` : job.cron === REPLY
      ? `${cadence(job.cron)}, until ${job.ends ? dayLabel(job.ends) : 'cancelled'}`
      : `${cadence(job.cron)}${job.recurring ? '' : ', once'}${next ? `, next ${whenLabel(next.getTime(), now)}` : ''}${job.recurring ? `, ${job.ends ? `until ${lastDay(job.ends)}` : 'no end'}` : ''}`
    return {
      id: job.id, paused, place: placeOf(job.key), key: job.key, fromOwner: job.fromOwner, recurring: job.recurring,
      when, next: next?.toISOString() ?? null, model: job.model ?? null, trigger: job.trigger ? triggerLine(job.trigger) : null,
      blocked: missing.get(job.id) ?? [], prompt: promptPreview(hide(job.prompt)), ...(runningKeys?.has(jobLane(job.key, job.id)) && { running: true as const }),
    }
  })
}

export function watchingNext(lines: string[], now: number): number | undefined {
  const jobs = cronJobsFromTranscript(lines, now - CRON_RECURRING_TTL).filter(j => j.recurring || now - j.created < DAY)
  let best: number | undefined
  for (const j of jobs) {
    let at: Date | undefined
    try { at = nextRun(j.cron, new Date(now), 7 * DAY) } catch { continue }
    if (at && (best === undefined || at.getTime() < best)) best = at.getTime()
  }
  return best
}

export function nextRuns(all: Schedule[], now: number): Map<string, number> {
  const out = new Map<string, number>()
  for (const s of all) {
    if (!s.recurring && s.lastFired) continue
    let at: Date | undefined
    try { at = nextRun(s.cron, new Date(now), 7 * DAY) } catch { continue }
    if (!at || (s.ends && at.getTime() >= s.ends)) continue
    if (at.getTime() < (out.get(s.key) ?? Infinity)) out.set(s.key, at.getTime())
  }
  return out
}

export const OWN_TURN_STOPPED = 'Stopping your request now. The rest of this thread stays as it is. Send it again when you are ready.'
export const STOP_REFUSED = 'Only the owner, or the teammate whose task started this thread, can stop it. You can end your own running request with `stop now`, while nobody else waits on the same run.'
export function stopReply(may: 'thread' | 'turn' | undefined, now: boolean, stopThread: () => string, endTurn: () => boolean) {
  if (may === 'thread') return stopThread()
  return may === 'turn' && now && endTurn() ? OWN_TURN_STOPPED : STOP_REFUSED
}

export function stopLine(r: { ok: true; ending?: true; asking?: true; cut?: 'busy' | 'asking'; dropped: number } | { refused: 'closed' }, jobs: string[], lanes = 0) {
  const n = jobs.length
  const kept = !n ? '' : ` ${n === 1 ? 'Its schedule keeps' : `Its ${n} schedules keep`} running: ${jobs.join('; ')}.`
  if ('refused' in r) return `No session runs in this thread.${kept}`
  const what = r.asking ? 'It waits on an approval, so it stops once that is answered. stop now cuts it.'
    : r.ending ? 'Stopping after the current turn.'
    : r.cut === 'busy' ? 'Stopped now: the turn in progress was cut.'
    : r.cut === 'asking' ? 'Stopped now: the approval it waited on was dropped.' : 'Stopped.'
  const let_go = !r.dropped ? '' : r.dropped === 1 ? ' 1 waiting message was let go.' : ` ${r.dropped} waiting messages were let go.`
  const side = !lanes ? '' : lanes === 1 ? ' Its side lane stops too.' : ` Its ${lanes} side lanes stop too.`
  return `${what}${let_go}${side}${kept} The next tag starts it again.`
}

const UNIT: Record<string, string> = { s: 'second', m: 'minute', h: 'hour', d: 'day' }
const spoken = (short: string) => { const n = Number(short.slice(0, -1)); return `${n} ${UNIT[short.slice(-1)]}${n === 1 ? '' : 's'}` }

export function statusSummary(f: { version?: string; upSec?: number; starts: Starts; schedules: number; spentToday: number; turnsToday: number; dailyAverage?: number }): { says: string; warn?: string } {
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
  const spent = `${f.turnsToday ? `spent $${f.spentToday.toFixed(2)} today over ${plural(f.turnsToday, 'turn')}` : 'spent nothing today'}${f.dailyAverage !== undefined ? `, against a 7-day average of $${f.dailyAverage.toFixed(2)}` : ''}`
  const parts = [
    f.version ? `I'm running ${f.version.split(' ')[0]}.` : f.upSec === undefined ? "I'm running." : '',
    f.upSec === undefined ? `I've ${spent}.` : `I've been up ${spoken(ago(f.upSec * 1000))} and ${spent}.`,
    f.schedules ? `${plural(f.schedules, 'schedule')}.` : '',
    f.starts.total > 1 ? `${startsLine(f.starts)}.` : '',
  ]
  const times = (k: number) => k === 1 ? 'once' : `${k} times`
  const bad = [...f.starts.crash ? [`crashed ${times(f.starts.crash)}`] : [], ...f.starts.unknown ? [`stopped ${times(f.starts.unknown)} without saying why`] : []]
  return { says: parts.filter(Boolean).join(' '), warn: bad.length ? `I ${bad.join(' and ')} in the last 24 hours.` : undefined }
}
