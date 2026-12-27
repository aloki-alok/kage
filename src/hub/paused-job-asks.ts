import { threadOfJobLane } from '../core/conversations.ts'
import { openWaiting } from '../core/ledgers.ts'

type Ledger = { add: (name: 'waiting', cells: string[]) => void; text: (name: 'waiting') => string }

const asked = (ledgers: Ledger, thread: string, start: string) => openWaiting(ledgers.text('waiting')).filter(i => i.thread === thread && i.what.startsWith(start))

export function askPausedJob(ledgers: Ledger, key: string, what: string) {
  const thread = threadOfJobLane(key)
  if (!asked(ledgers, thread, what).length) ledgers.add('waiting', ['open', thread, '', what])
}

export function closePausedJob(ledgers: Ledger, key: string, id: string) {
  const thread = threadOfJobLane(key)
  for (const i of asked(ledgers, thread, `Job ${id} is paused:`)) ledgers.add('waiting', ['expired', thread, '', i.what])
}
