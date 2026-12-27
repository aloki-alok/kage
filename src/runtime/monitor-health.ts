import type { Store } from './store.ts'
import { parseCron, type Schedule } from '../core/cron.ts'
import { ownerLines } from '../core/messages.ts'
import { log } from './log.ts'
import type { JobRuns, JobState } from '../core/tripwire.ts'

const WEEK = 7 * 86400000
const REPORT_LIMIT = 3
const RAISE_AGAIN_MS = 86400000

function kagelet(key: string, id: string) {
  const name = key.split('#side-kagelet-')[1]
  return name && id === 'kagelet-' + name ? name : undefined
}

export function sentToKagelet(store: Store, key: string, id: string, replayed = false) {
  if (replayed || !kagelet(key, id)) return
  const state = store.jobState(id)
  store.setJobState(id, { ...state, unreported: (state.unreported ?? 0) + 1 })
}

export function reportHint(store: Store, s: Schedule) {
  if (!kagelet(s.key, s.id) || !store.jobState(s.id).unreported) return ''
  return 'Your previous scheduled task has no report yet. Check what already ran before repeating any work. Finish with the report tool, even if nothing changed. Include any blocker in needs.\n'
}

type Change = { text: string; mark?: JobState['healthNote'] }

function notice(job: Schedule, state: JobState, threshold: number, now: number): Change | undefined {
  const name = kagelet(job.key, job.id)
  const prior = state.healthNote
  if (name) {
    if (prior === 'silent' && !state.unreported) return { text: `${name} reported again.` }
    if (!prior && (state.unreported ?? 0) >= REPORT_LIMIT) return { text: `${name} received ${state.unreported} scheduled tasks without a report. Check its last run.`, mark: 'silent' }
    return
  }
  if (state.refused) {
    const why = state.refused.startsWith('changed or missing:') ? 'Review its changed or missing files.' : 'Review the probe settings.'
    if (prior !== 'stopped' && !state.dead) return { text: `Job ${job.id} stopped. ${why}`, mark: 'stopped' }
    return
  }
  if (state.fails >= threshold * 2 && prior !== 'failing' && now - (state.reported ?? 0) >= RAISE_AGAIN_MS) return { text: `Job ${job.id} failed ${state.fails} times in a row. Check the last error.`, mark: 'failing' }
  if (prior && !state.fails && state.fp && !state.blocked && !state.undelivered) return { text: `Job ${job.id} succeeded on its latest check.` }
}

export function monitorHealth(store: Store, now: number, threshold: number, save: (text: string, at: number) => boolean, busy: (key: string) => boolean = () => false) {
  const changes = []
  for (const job of store.schedules()) {
    if (job.ends && job.ends <= now || !job.lastFired || now - job.lastFired > WEEK) continue
    if (kagelet(job.key, job.id) ? busy(job.key) : job.trigger?.kind !== 'probe' || !threshold) continue
    const state = store.jobState(job.id)
    const change = notice(job, state, threshold, now)
    if (change) changes.push({ id: job.id, state, ...change })
  }
  const stale = staleJobs(store, now), texts = [...changes, ...stale].map(c => c.text)
  if (!texts.length || !save(texts.join('\n'), now)) return
  for (const { id, state, mark } of changes) store.setJobState(id, { ...state, healthNote: mark })
  for (const { id } of stale) noteRun(store, id, r => ({ ...r, told: true }))
}

function noteRun(store: Store, id: string, change: (runs: JobRuns) => JobRuns) {
  const state = store.jobState(id)
  store.setJobState(id, { ...state, runs: change(state.runs ?? { failed: 0, skipped: 0 }) })
}

export function jobRan(store: Store, id: string, ok: boolean, now: number) {
  noteRun(store, id, r => ok ? { okAt: now, failed: 0, skipped: 0 } : { ...r, badSince: r.badSince ?? now, badAt: now, failed: r.failed + 1 })
}

export function jobSkipped(store: Store, id: string, n: number, now: number) {
  noteRun(store, id, r => ({ ...r, badSince: r.badSince ?? now, badAt: now, missedAt: now, skipped: r.skipped + n }))
}

const atMostDaily = (cron: string) => { const { sets } = parseCron(cron); return sets[0]!.size * sets[1]!.size === 1 }

export function skipOld(store: Store, skipped: Record<string, number>, now: number, hours: number, tell?: (text: string) => void) {
  const byId = new Map(store.schedules().map(s => [s.id, s])), missed: string[] = []
  for (const [id, n] of Object.entries(skipped)) {
    const s = byId.get(id)!
    store.fired(id, now)
    jobSkipped(store, id, n, now)
    log('missed', id, `${n} run${n === 1 ? '' : 's'}`, `older than ${hours} h`)
    if (atMostDaily(s.cron)) missed.push(`${id} in ${store.conversation(s.key)?.place ?? 'a thread'}`)
  }
  if (missed.length) tell?.(ownerLines.jobsMissed(missed, hours))
}

function staleJobs(store: Store, now: number) {
  return store.schedules().flatMap(job => {
    const { runs, toldNeverRuns } = store.jobState(job.id)
    if (kagelet(job.key, job.id) || toldNeverRuns || !runs || runs.told || !(now - (runs.badSince ?? now) >= WEEK)) return []
    if ((runs.badAt ?? 0) < job.lastFired) return []
    const count = `${runs.failed} ${runs.failed === 1 ? 'run' : 'runs'} failed and ${runs.skipped} ${runs.skipped === 1 ? 'was' : 'were'} skipped`
    return [{ id: job.id, text: `Job ${job.id} has not succeeded for 7 days: ${count}. Check it with \`kage schedule list\`.` }]
  })
}
