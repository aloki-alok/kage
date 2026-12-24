import { followUp } from './follow-ups.ts'
import type { FollowUp } from '../core/tripwire.ts'
import { log } from './log.ts'
import { MAIN_CHAT, parseSessionKey, threadOfJobLane } from '../core/conversations.ts'
import { EVENT, nextRun, parseCron, REPLY, type Schedule } from '../core/cron.ts'
import { modelRefusal } from '../core/config.ts'
import { buildProbe, tripwireCfg, type ProbeArg, type TripwireSettings, type TuneArg } from './probe-jobs.ts'
import { safePattern, type Trigger } from '../core/tripwire.ts'
import { neverRunsRefusal, twinLacks, wakeLacks } from '../core/job-needs.ts'
import { pin } from './probes.ts'
import type { Store } from './store.ts'

const PER_THREAD = 50
const DAY = 24 * 3600_000
const RUNS_WITHIN = 4 * 366 * DAY
export const WATCH_DAYS = 7

type Host = { shared?: () => readonly string[]; activeKagelet?: (name: string) => boolean; store: Store; trusted: (key: string) => boolean; tripwires?: () => TripwireSettings; job: { laneDefault: () => boolean } }
export type NewJob = Pick<Schedule, 'id' | 'cron' | 'prompt' | 'recurring' | 'trigger' | 'appReply' | 'needs' | 'model' | 'objective' | 'ends'> & { waitFor?: Pick<FollowUp, 'source' | 'event'>; lane?: boolean; byOwner?: boolean; probe?: ProbeArg; shadow?: { of: string; live: string }; replaces?: string }

const inTwinPair = (store: Store, id: string) => !!store.jobState(id).shadow || store.schedules().some(s => store.jobState(s.id).shadow?.of === id)

export function handOver(store: Store, s: Schedule) {
  const old = store.jobState(s.id).replaces
  if (!old || !store.removeSchedule(old, s.key)) return
  const { replaces: _, ...state } = store.jobState(s.id)
  store.setJobState(s.id, state)
  log('job', s.id, 'took over from', old, 'and removed it, for', s.key)
}

export const listOf = (store: Store, key: string) => store.schedules().filter(s => s.key === threadOfJobLane(key))
const trustOf = (o: Host, key: string) => ({ ownerThread: o.trusted(key), probesOn: tripwireCfg(o.tripwires?.() ?? {}).on, shared: o.shared?.() })
const patternMaxOf = (o: Host) => tripwireCfg(o.tripwires?.() ?? {}).patternMax

function triggerOf(o: Host, j: NewJob, watch: boolean, event: boolean): Trigger | undefined | string {
  if (!j.probe) return j.trigger
  if (watch || (event && j.trigger?.kind !== 'channel')) return 'a probe needs a clock schedule or a channel watch, not @reply or a webhook'
  if (!event && !j.recurring) return 'a probe job must recur: it only wakes on a change'
  const p = buildProbe(j.probe, patternMaxOf(o))
  if (typeof p === 'string') return p
  return j.trigger?.kind === 'channel' ? { ...j.trigger, probe: p } : { kind: 'probe', probe: p }
}

export function add(o: Host, from: string, j: NewJob, now: number): string | undefined {
  const { store } = o
  const key = threadOfJobLane(from)
  const watch = j.cron === REPLY, event = j.cron === EVENT
  if (!watch && !event) {
    try { parseCron(j.cron) } catch (e) { return (e as Error).message }
    if (!nextRun(j.cron, new Date(now), RUNS_WITHIN)) return `${j.cron} never runs`
  }
  const c = store.conversation(key)?.conversation
  if (!c) return 'no conversation with that key'
  if (c.connector !== 'slack' && c.connector !== 'mac') return 'schedules work in Slack threads and private app chats'
  if (c.connector === 'mac' && !j.appReply) return 'a private app check needs an app turn'
  if (j.appReply && c.connector !== 'mac' && key !== MAIN_CHAT) return 'an app check cannot run in a Slack thread'
  if (j.appReply && (j.lane || j.model)) return 'an app check stays in its chat. Leave out lane and model.'
  if (j.appReply && (watch || event || j.trigger || j.probe || j.shadow || j.replaces)) return 'use a timed check in the app. Event notices and probe failures go to Slack.'
  if (watch && c.agentDm) return 'a watch needs a thread other people write in; only you write in this DM'
  if (listOf(store, key).length >= PER_THREAD) return `this thread already has ${PER_THREAD} schedules`
  const lane = !watch && (event || (j.lane ?? (!j.appReply && o.job.laneDefault())))
  if (j.model) { const bad = modelRefusal(j.model) ?? (lane ? undefined : 'a job with its own model needs its own lane: drop lane false, or the model'); if (bad) return bad }
  const trigger = triggerOf(o, j, watch, event)
  if (typeof trigger === 'string') return trigger
  if (j.shadow) {
    const of = j.shadow.of
    if (!listOf(store, key).some(s => s.id === of)) return `no job ${of} in this thread to shadow`
    if (store.jobState(of).shadow) return `${of} is itself a twin: shadow the job it shadows`
  }
  if (j.replaces) {
    if (!listOf(store, key).some(s => s.id === j.replaces)) return `no job ${j.replaces} in this thread to replace`
    if (inTwinPair(store, j.replaces)) return `job ${j.replaces} is in a twin pair: end the twin first, then replace the job`
  }
  const initial = followUp(store, j, o.activeKagelet)
  if (typeof initial === 'string') return initial
  const { waitFor: _wait, probe: _, shadow, byOwner, replaces, ends: asked, ...rest } = j
  const ends = shadow ? listOf(store, key).find(s => s.id === shadow.of)?.ends : asked
  const plain = { ...rest, ...(ends && { ends }) }
  const made: Schedule = { ...plain, lane: undefined, ...(trigger && { trigger }), key, fromOwner: o.trusted(key), created: now, lastFired: 0 }
  const lacks = shadow ? twinLacks(listOf(store, key).find(s => s.id === shadow.of)!, made, trustOf(o, key)) : []
  if (lacks.length) return `job ${shadow!.of} needs ${lacks.join(', ')}, and a twin woken by a post, a hook or a probe runs with a teammate's trust, which cannot use them, so it could never do that step. Keep ${shadow!.of} on its clock, or shadow it with a clock twin.`
  const never = neverRunsRefusal({ ...made, lane: lane || undefined, ...(byOwner && { byOwner: true }) }, trustOf(o, key))
  if (never) return never
  store.addSchedule({ ...plain, ...(trigger && { trigger }), key, fromOwner: o.trusted(key), ...(byOwner && { byOwner: true }), created: now, lastFired: 0, ...(lane ? { lane: true } : { lane: undefined }), ...(watch && { recurring: true, ends: Math.min(j.ends ?? Infinity, now + WATCH_DAYS * DAY) }), ...(event && { recurring: true }) }, initial)
  if (shadow) store.setJobState(j.id, { ...store.jobState(j.id), shadow: { of: shadow.of, live: shadow.live, since: now } })
  if (replaces) store.setJobState(j.id, { ...store.jobState(j.id), replaces })
  log('scheduled', j.id, j.cron, 'for', key)
}

export function adopt(store: Store, jobs: (Pick<Schedule, 'id' | 'key' | 'cron' | 'prompt' | 'recurring' | 'fromOwner' | 'created'>)[], ranUntil: number) {
  const adopted: string[] = [], skipped: string[] = []
  for (const j of jobs) {
    let ok = store.conversation(j.key)?.conversation.connector === 'slack'
    try { parseCron(j.cron) } catch { ok = false }
    if (!ok) { skipped.push(j.id); continue }
    const [, , dom, month] = j.cron.trim().split(/\s+/)
    const ends = dom !== '*' && month !== '*' ? { ends: j.created + 7 * DAY } : {}
    store.addSchedule(j.recurring ? { ...j, ...ends, lastFired: ranUntil } : { ...j, created: Math.max(j.created, ranUntil), lastFired: 0 })
    adopted.push(j.id)
  }
  return { adopted, skipped }
}

export function tune(o: Host, from: string, id: string, t: TuneArg, now: number): string | undefined {
  const { store } = o
  const s = store.schedules().find(x => x.id === id && x.key === threadOfJobLane(from))
  const { needs, ...probeChange } = t
  const setNeeds = () => { if (!needs) return; store.setNeeds(id, needs); const { missing: _, toldNeverRuns: _told, ...rest } = store.jobState(id); store.setJobState(id, rest) }
  if (!s) return `no ${needs && !Object.keys(probeChange).length ? '' : 'probe '}job ${id} in this thread`
  const never = needs && neverRunsRefusal({ ...s, needs }, trustOf(o, s.key))
  if (never) return never
  if (needs && !Object.keys(probeChange).length) { setNeeds(); return }
  if (s.appReply) return 'a private app check cannot switch to a probe that posts to Slack'
  if (!s.trigger && t.command !== undefined) return toProbe(o, s, t, now, setNeeds)
  const tr = s.trigger
  if (tr?.kind === 'channel' && t.cron !== undefined) return `${id} wakes on a channel, not a cron`
  if (tr?.kind !== 'probe' && !(tr?.kind === 'channel' && (tr.probe || t.command !== undefined))) return `${id} is not a probe job`
  const old = tr.probe ?? { command: '', pins: {}, ignore: [], reads: [], writes: [] }
  const cron = t.cron ?? s.cron
  if (tr.kind === 'probe') {
    try { parseCron(cron) } catch (e) { return (e as Error).message }
    if (!nextRun(cron, new Date(now), RUNS_WITHIN)) return `${cron} never runs`
  }
  const patternMax = patternMaxOf(o)
  for (const r of t.ignore ?? []) { const why = safePattern(r, patternMax); if (why) return `ignore ${why}` }
  const command = t.command?.trim() ?? old.command
  if (!command) return 'the probe command is empty'
  const next = { command, ignore: t.ignore ?? old.ignore, reads: t.reads ?? old.reads, writes: t.writes ?? old.writes }
  const fresh = pin(command, next)
  const pins = t.command === undefined ? Object.fromEntries(Object.entries(fresh).map(([p, h]) => [p, old.pins[p] ?? h])) : fresh
  setNeeds()
  const reset = tr.kind === 'channel' ? 'command' : t.command !== undefined ? 'command' : t.ignore !== undefined ? 'baseline' : false
  store.tuneSchedule(id, cron, tr.kind === 'channel' ? { ...tr, probe: { ...next, pins } } : { kind: 'probe', probe: { ...next, pins } }, reset)
  log('tuned', id, 'for', s.key)
}

function toProbe(o: Host, s: Schedule, t: TuneArg, now: number, setNeeds: () => void): string | undefined {
  const probe = { command: t.command!, ...t.ignore && { ignore: t.ignore }, ...t.reads && { reads: t.reads }, ...t.writes && { writes: t.writes } }
  const trigger = triggerOf(o, { ...s, probe }, s.cron === REPLY, s.cron === EVENT)
  if (typeof trigger === 'string' || !trigger) return trigger ?? 'the probe command is empty'
  const lacks = wakeLacks(t.needs ?? s.needs, o.shared?.())
  if (lacks.length) return `${s.id} needs ${lacks.join(', ')}, but a probe wake runs with a teammate's trust, which cannot use them, so its runs could not do that step. Keep it on its clock, or give it needs it can use with the command.`
  const cron = t.cron ?? s.cron
  try { parseCron(cron) } catch (e) { return (e as Error).message }
  if (!nextRun(cron, new Date(now), RUNS_WITHIN)) return `${cron} never runs`
  setNeeds()
  o.store.tuneSchedule(s.id, cron, trigger, 'command')
  log('made', s.id, 'a probe job for', s.key)
}

export function move(o: Host, from: string, id: string, to: string, now: number): string | undefined {
  const { store } = o
  const key = threadOfJobLane(from)
  const job = listOf(store, key).find(s => s.id === id)
  if (!job) return `no job ${id} in this thread`
  if (job.appReply) return 'a private app check cannot move to Slack'
  if (to === key) return `job ${id} is already in that thread`
  const c = store.conversation(to)?.conversation ?? parseSessionKey(to)?.conversation
  if (c?.connector !== 'slack') return 'jobs move to Slack threads only'
  if (c.agentDm || !c.thread || to.includes('#')) return 'give a Slack thread: a channel and a thread_ts'
  if (listOf(store, to).length >= PER_THREAD) return `that thread already has ${PER_THREAD} schedules`
  if (inTwinPair(store, id)) return `job ${id} is in a twin pair: end the twin first, then move the job`
  const never = !neverRunsRefusal(job, trustOf(o, key)) && neverRunsRefusal({ ...job, key: to, fromOwner: job.fromOwner && o.trusted(to) }, trustOf(o, to))
  if (never) return never
  if (!store.conversation(to)) store.seen(to, c, store.conversation(key)?.conversation.chat === c.chat ? store.conversation(key)!.place : c.chat, now)
  store.moveSchedule(id, key, to, job.fromOwner && o.trusted(to))
  log('moved', id, 'from', key, 'to', to)
}
