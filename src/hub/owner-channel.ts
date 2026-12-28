import type { Config } from '../core/config.ts'
import { noticeOf } from '../core/messages.ts'
import { postEvent } from '../core/post-kinds.ts'
import type { openLedgers } from '../runtime/ledger.ts'
import type { ownerNotes } from '../runtime/owner-notes.ts'
import type { Store } from '../runtime/store.ts'
import { calmNotices } from './calm.ts'

type Noting = { config: Config; store: Store; notes: ReturnType<typeof ownerNotes>; ledgers: ReturnType<typeof openLedgers> }

export function appNotices({ config, store, notes, ledgers }: Noting) {
  const keepNote = (text: string) => {
    const kept = notes.add(text, Date.now())
    if (kept) ledgers.event(postEvent(`notice:${noticeOf(text)}`, 'owner', 'app'))
    return kept
  }
  const calm = calmNotices({
    saved: store,
    on: () => config.owner?.notices !== 'all',
    now: Date.now,
    logged: (what, reach) => ledgers.event(postEvent(`notice:${what}`, reach, 'quiet')),
  })
  return { keepNote, calm }
}
