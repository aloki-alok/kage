import { jobSpendSince } from '../core/ledgers.ts'
import { ownerLines } from '../core/messages.ts'
import type { Store } from '../runtime/store.ts'

type Options = { cap: () => number | null | undefined; costs: (since: number) => string; tell: (text: string) => void; store: Pick<Store, 'load' | 'save'> }

const TOLD = 'job-budget-told'
const READ_EVERY_MS = 60_000
const usd = (n: number) => `$${n.toFixed(2)}`

export function jobBudget(o: Options) {
  let read = { at: -Infinity, midnight: 0, usd: 0 }
  const spent = (now: number) => {
    const midnight = new Date(now).setHours(0, 0, 0, 0)
    if (midnight !== read.midnight || now - read.at >= READ_EVERY_MS) read = { at: now, midnight, usd: jobSpendSince(o.costs(midnight), midnight) }
    return read.usd
  }
  function held(now: number): boolean {
    const cap = o.cap()
    if (cap == null) return false
    const today = spent(now)
    if (today < cap) return false
    const day = new Date(now).toDateString()
    if (o.store.load(TOLD) !== day) {
      o.store.save(TOLD, day)
      o.tell(ownerLines.jobsOverBudget(usd(today), usd(cap)))
    }
    return true
  }
  return { spent, held }
}
