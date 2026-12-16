import { checkIssue, scheduleRows } from '../core/board.ts'
import { jobStatesIn, pausedJobsIn, schedulesIn } from './store.ts'

export function scheduleRowsIn(path: string, placeOf: (key: string) => string, now: number, runningKeys?: ReadonlySet<string>) {
  const states = jobStatesIn(path)
  const missing = new Map([...states].map(([id, state]) => [id, state.missing ?? []] as const))
  const rows = scheduleRows(schedulesIn(path), pausedJobsIn(path), missing, placeOf, now, runningKeys)
  return rows.map((row): typeof row & { issue?: ReturnType<typeof checkIssue> } => {
    const issue = !row.paused && checkIssue(states.get(row.id), row.recurring)
    if (!issue) return row
    if (states.get(row.id)?.appRetry && !row.recurring) {
      const after = states.get(row.id)?.appRetry?.after
      return { ...row, issue, when: after ? 'retry pending' : 'delivery stopped', next: after ? new Date(after).toISOString() : null }
    }
    return { ...row, issue }
  })
}
