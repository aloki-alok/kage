import type { Schedule } from '../core/cron.ts'
import type { FollowUp, JobState } from '../core/tripwire.ts'
import type { Store } from './store.ts'
import type { NewJob } from './schedule-edits.ts'

export function followUp(store: Store, job: NewJob, activeKagelet?: (name: string) => boolean): JobState | string | undefined {
  const w = job.waitFor
  if (!w) return
  if (!job.appReply || !job.byOwner || job.recurring || job.ends || job.objective) return 'Use a one-time check from the owner in the app. The cron sets the deadline.'
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(w.source)) return 'Give a job id or Kagelet name.'
  if (w.event === 'report' && !activeKagelet?.(w.source)) return 'Choose an active Kagelet.'
  if (w.event === 'report') return { fails: 0, follow: { event: w.event, source: w.source } }
  const source = store.schedules().find(s => s.id === w.source)
  if (source?.trigger?.kind !== 'probe') return 'Choose an active probe job.'
  const state = store.jobState(source.id)
  if (w.event === 'change' && !state.fp) return 'Wait for the first successful probe before watching for changes.'
  if (w.event === 'recovery' && !state.refused && !state.fails) return 'This probe is already healthy or has never run.'
  return { fails: 0, follow: { event: w.event, source: source.id, created: source.created, baseline: state.fp } }
}

export function recordReport(store: Store, key: string) {
  const name = key.split('#side-kagelet-')[1]
  if (!name) return
  for (const job of store.schedules()) {
    if (job.key === key && job.id === 'kagelet-' + name) {
      const { unreported, ...state } = store.jobState(job.id)
      if (unreported) store.setJobState(job.id, state)
    }
    if (!job.appReply || job.recurring) continue
    const state = store.jobState(job.id), w = state.follow
    if (w?.event === 'report' && w.source === name && !w.reason) store.setJobState(job.id, { ...state, follow: { ...w, reason: 'observed' } })
  }
}

function signal(w: FollowUp, active: Schedule[], store: Store, threshold: number) {
  const source = active.find(s => s.id === w.source && s.created === w.created)
  if (source?.trigger?.kind !== 'probe') return 'source unavailable'
  const state = store.jobState(w.source)
  if (state.refused || state.fails >= threshold) return w.event === 'failure' ? 'observed' : undefined
  if (!state.fp || state.fails) return
  if (w.event === 'recovery' || w.event === 'change' && w.baseline !== state.fp) return 'observed'
}

export function collectFollowUps(store: Store, active: Schedule[], fire: Schedule[], threshold: number) {
  for (const job of active) {
    if (!job.appReply || job.recurring) continue
    const state = store.jobState(job.id), w = state.follow
    if (!w || w.sentAt) continue
    const due = fire.includes(job)
    const observed = w.reason ?? (w.event === 'report' ? undefined : signal(w, active, store, threshold))
    const reason = observed ?? (due ? 'deadline reached' : undefined)
    if (!reason) continue
    if (!w.reason) store.setJobState(job.id, { ...state, follow: { ...w, reason } })
    if (!due) fire.push(job)
  }
}

function followPrompt(w: FollowUp | undefined, content: string) {
  if (!w) return content
  return `Follow-up (${w.reason ?? 'manual check'}): ${w.event} for ${w.source}. Verify the current facts before reporting. A signal alone does not prove the task finished. If unverified, say what is missing. Keep the result in this app chat.\n${content}`
}

export function finishCheck(store: Store, key: string, id: string, at: number) {
  if (at && store.jobState(id).follow?.sentAt === at) store.removeSchedule(id, key)
}

export function dispatchApp(store: Store, s: Schedule, now: number, content: string, send: (text: string, at?: number) => boolean) {
  const { appRetry, ...state } = store.jobState(s.id)
  const w = state.follow
  if (w) store.setJobState(s.id, { ...state, follow: { ...w, sentAt: now } })
  if (!send(followPrompt(w, content), w && now)) {
    const attempts = (appRetry?.attempts ?? 0) + 1
    const wait = [60_000, 300_000][attempts - 1]
    store.setJobState(s.id, { ...state, appRetry: { attempts, ...wait && { after: now + wait } } })
    return 'the app check could not reach its chat'
  }
  if (w) return
  if (!s.recurring) store.removeSchedule(s.id)
  else {
    store.fired(s.id, now)
    if (appRetry) store.setJobState(s.id, state)
  }
}
