import type { AppCard } from '../src/core/app-contract.ts'
import type { threadRows } from '../src/core/board.ts'
import type { KageletRow } from '../src/core/kagelets/kagelet.ts'
import type { scheduleRowsIn } from '../src/runtime/schedule-list.ts'

type KeysOf<Row> = Row extends unknown ? keyof Row : never
type Decided<Row> = Record<KeysOf<Row>, 'hide' | 'safe'>

const thread: Decided<ReturnType<typeof threadRows>[number]> = {
  key: 'safe', place: 'hide', connector: 'safe', state: 'safe', lastSeen: 'safe', ageMs: 'safe', topic: 'hide', preview: 'hide', replyAt: 'safe', failed: 'safe',
  title: 'hide', pinned: 'safe', muted: 'safe', archived: 'safe',
}

const job: Decided<ReturnType<typeof scheduleRowsIn>[number]> = {
  id: 'safe', paused: 'safe', place: 'hide', key: 'safe', fromOwner: 'safe', recurring: 'safe', when: 'safe', next: 'safe', model: 'hide', trigger: 'hide', blocked: 'hide',
  prompt: 'hide', running: 'safe', lastSuccess: 'safe', lastFailure: 'safe', lastMissed: 'safe', failedInARow: 'safe', skipped: 'safe', issue: 'safe',
}

const kagelet: Decided<KageletRow> = {
  name: 'safe', state: 'safe', error: 'hide', archived: 'safe', key: 'safe', link: 'safe', cron: 'safe', after: 'safe', takes: 'hide', tools: 'safe', lastRun: 'safe', next: 'safe',
  costToday: 'safe', avg7: 'safe', result: 'hide', by: 'safe', why: 'hide', model: 'safe', modelWhy: 'hide', standing: 'safe', running: 'safe',
}

const card: Decided<AppCard> = { id: 'safe', key: 'safe', tool: 'safe', preview: 'hide', at: 'safe', always: 'safe', held: 'safe', title: 'hide', kind: 'safe', place: 'hide' }

export const ROW_FIELDS = { thread, job, kagelet, card }
