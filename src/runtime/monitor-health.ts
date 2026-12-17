import type { Store } from './store.ts'
import type { Schedule } from '../core/cron.ts'
import type { JobState } from '../core/tripwire.ts'

const WEEK = 7 * 86400000
const REPORT_LIMIT = 3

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

function notice(job: Schedule, state: JobState, threshold: number): Change | undefined {
  const name = kagelet(job.key, job.id)
  const prior = state.healthNote
  if (name) {
    if (prior === 'silent' && !state.unreported) return { text: `${name} reported again.` }
    if (!prior && (state.unreported ?? 0) >= REPORT_LIMIT) return { text: `${name} received ${state.unreported} scheduled tasks without a report. Check its last run.`, mark: 'silent' }
    return
  }
  if (state.refused) {
    const why = state.refused.startsWith('changed or missing:') ? 'Review its changed or missing files.' : 'Review the probe settings.'
    if (prior !== 'stopped') return { text: `Job ${job.id} stopped. ${why}`, mark: 'stopped' }
    return
  }
  if (state.fails >= threshold * 2 && prior !== 'failing') return { text: `Job ${job.id} failed ${state.fails} times in a row. Check the last error.`, mark: 'failing' }
  if (prior && !state.fails && state.fp && !state.blocked && !state.undelivered) return { text: `Job ${job.id} succeeded on its latest check.` }
}

export function monitorHealth(store: Store, now: number, threshold: number, save: (text: string, at: number) => boolean, busy: (key: string) => boolean = () => false) {
  const changes = []
  for (const job of store.schedules()) {
    if (job.ends && job.ends <= now || !job.lastFired || now - job.lastFired > WEEK) continue
    if (kagelet(job.key, job.id) ? busy(job.key) : job.trigger?.kind !== 'probe' || !threshold) continue
    const state = store.jobState(job.id)
    const change = notice(job, state, threshold)
    if (change) changes.push({ id: job.id, state, ...change })
  }
  if (!changes.length || !save(changes.map(c => c.text).join('\n'), now)) return
  for (const { id, state, mark } of changes) store.setJobState(id, { ...state, healthNote: mark })
}
