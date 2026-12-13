import { inboxItem, inboxPick, type inboxItems } from '../core/inbox.ts'
import type { Ledgers } from '../runtime/ledger.ts'
import type { Store } from '../runtime/store.ts'

type Item = ReturnType<typeof inboxItems>[number]
type Answer = { text: string } | { refused: string }
const SLACK_THREAD = /^([A-Z0-9]+):(\d+\.\d+)$/

export function ownerInbox(o: { store: Store; ledgers: Ledgers; placeOf: (thread: string) => string; post: (channel: string, thread_ts: string, text: string) => Promise<void> }) {
  async function perform(item: Item, action: 'send' | 'skip', label?: string): Promise<Answer> {
    const place = o.placeOf(item.thread)
    if (action === 'skip') {
      o.ledgers.add('waiting', ['expired', item.thread, '', item.what])
      return { text: label ? `Dropped item ${label} (${place}).` : `Dropped ${place}.` }
    }
    const at = SLACK_THREAD.exec(item.thread)
    if (!at) return { refused: 'This item is not a Slack thread. Answer it where it came from.' }
    o.ledgers.add('waiting', ['sent', item.thread, '', item.what])
    try { await o.post(at[1]!, at[2]!, item.draft) } catch (e) {
      o.ledgers.add('waiting', ['open', item.thread, item.link, item.what, '', '', '', '', item.draft])
      return { refused: `Not posted: ${(e as Error).message}. It is back on your waiting list.` }
    }
    return { text: `Posted the draft in ${place}.` }
  }
  const say = async (item: Item, action: 'send' | 'skip', label?: string): Promise<string> => {
    const r = await perform(item, action, label)
    return 'text' in r ? r.text : r.refused.startsWith('Not posted') ? r.refused : `Not done: ${r.refused}`
  }
  return {
    async act(c: { action: 'send' | 'skip'; n: number }): Promise<string> {
      const shown = (o.store.load('inbox') ?? []) as Item[]
      const { item, refused } = inboxPick(shown, o.ledgers.text('waiting'), c)
      if (!item) return `Not done: ${refused}.`
      return say(item, c.action, String(c.n))
    },
    async actOn(c: { thread: string; when: string; action: 'send' | 'skip' }): Promise<Answer> {
      const item = inboxItem(o.ledgers.text('waiting'), c.thread, c.when)
      if (!item) return { refused: 'That item is already answered or gone.' }
      if (c.action === 'send' && !item.draft) return { refused: 'This item has no draft. Answer it in its thread.' }
      return perform(item, c.action)
    },
  }
}
