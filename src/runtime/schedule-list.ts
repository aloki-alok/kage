import { checkIssue, scheduleRows } from '../core/board.ts'
import { jobStatesIn, pausedJobsIn, schedulesIn } from './store.ts'

export function scheduleRowsIn(path: string, placeOf: (key: string) => string, now: number, runningKeys?: ReadonlySet<string>, hide?: (s: string) => string) {
  const states = jobStatesIn(path)
  const missing = new Map([...states].map(([id, state]) => [id, state.missing ?? []] as const))
  const rows = scheduleRows(schedulesIn(path), pausedJobsIn(path), missing, placeOf, now, runningKeys, hide)
  const day = (at?: number) => at ? new Date(at).toISOString() : null
  const counted = rows.map(row => {
    const runs = states.get(row.id)?.runs
    return { ...row, lastSuccess: day(runs?.okAt), lastFailure: day(runs?.badAt), lastMissed: day(runs?.missedAt), failedInARow: runs?.failed ?? 0, skipped: runs?.skipped ?? 0 }
  })
  return counted.map((original): typeof original & { issue?: ReturnType<typeof checkIssue> } => {
    const follow = states.get(original.id)?.follow
    if (follow?.sentAt) {
      const stale = now - follow.sentAt >= 15 * 60_000
      return { ...original, trigger: `${follow.event} from ${follow.source}`, when: 'awaiting an answer', next: null,
        ...stale && { issue: { kind: 'undelivered', message: 'No confirmed answer yet. Review the chat before retrying.' } } }
    }
    const row = follow ? { ...original, trigger: `${follow.event} from ${follow.source}, ${follow.reason ?? 'waiting until deadline'}` } : original
    const issue = !row.paused && checkIssue(states.get(row.id), row.recurring)
    if (!issue) return row
    if (states.get(row.id)?.appRetry && !row.recurring) {
      const after = states.get(row.id)?.appRetry?.after
      return { ...row, issue, when: after ? 'retry pending' : 'delivery stopped', next: after ? new Date(after).toISOString() : null }
    }
    return { ...row, issue }
  })
}
