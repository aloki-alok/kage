import { inboxPick, type inboxItems } from '../core/inbox.ts'
import type { Ledgers } from '../runtime/ledger.ts'
import type { Store } from '../runtime/store.ts'

type Item = ReturnType<typeof inboxItems>[number]
const SLACK_THREAD = /^([A-Z0-9]+):(\d+\.\d+)$/

export function ownerInbox(o: { store: Store; ledgers: Ledgers; placeOf: (thread: string) => string; post: (channel: string, thread_ts: string, text: string) => Promise<void> }) {
  return {
    async act(c: { action: 'send' | 'skip'; n: number }): Promise<string> {
      const shown = (o.store.load('inbox') ?? []) as Item[]
      const { item, refused } = inboxPick(shown, o.ledgers.text('waiting'), c)
      if (!item) return `Not done: ${refused}.`
      if (c.action === 'skip') {
        o.ledgers.add('waiting', ['expired', item.thread, '', ''])
        return `Dropped item ${c.n} (${o.placeOf(item.thread)}).`
      }
      const at = SLACK_THREAD.exec(item.thread)
      if (!at) return `Not done: item ${c.n} is not a Slack thread. Answer it where it came from.`
      o.ledgers.add('waiting', ['sent', item.thread, '', ''])
      try { await o.post(at[1]!, at[2]!, item.draft) } catch (e) {
        o.ledgers.add('waiting', ['open', item.thread, item.link, item.what, '', '', '', '', item.draft])
        return `Not posted: ${(e as Error).message}. It is back on your waiting list.`
      }
      return `Posted the draft in ${o.placeOf(item.thread)}.`
    },
  }
}
