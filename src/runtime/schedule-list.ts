import { scheduleRows } from '../core/board.ts'
import { missingToolsIn, pausedJobsIn, schedulesIn } from './store.ts'

export function scheduleRowsIn(path: string, placeOf: (key: string) => string, now: number, runningKeys?: ReadonlySet<string>) {
  return scheduleRows(schedulesIn(path), pausedJobsIn(path), missingToolsIn(path), placeOf, now, runningKeys)
}
