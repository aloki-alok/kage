import { inboxItem, inboxPick, type InboxAct, type inboxItems } from '../core/inbox.ts'
import { withBrief } from '../core/ask-brief.ts'
import { openWaiting } from '../core/ledgers.ts'
import type { Ledgers } from '../runtime/ledger.ts'
import type { Store } from '../runtime/store.ts'

type Item = ReturnType<typeof inboxItems>[number]
type Answer = { text: string; held?: true } | { refused: string }
const SLACK_THREAD = /^([A-Z0-9]+):(\d+\.\d+)$/

export function ownerInbox(o: { reopen: (c: { thread: string; what: string }) => Answer; store: Store; ledgers: Ledgers; placeOf: (thread: string) => string; post: (channel: string, thread_ts: string, text: string) => Promise<void>; tell: (key: string, text: string, about: { what: string; quote?: string; onComputer?: true }) => { ok: true; held?: true } | { refused: string } }) {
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
      o.ledgers.add('waiting', withBrief(['open', item.thread, item.link, item.what, '', '', '', '', item.draft], item.brief))
      return { refused: `Not posted: ${(e as Error).message}. It is back on your waiting list.` }
    }
    return { text: `Posted the draft in ${place}.` }
  }
  function answer(item: Item, text: string, quote?: string, onComputer?: true): Answer {
    if (quote !== undefined && grantsTrust(item)) return { refused: 'That one asks for a standing permission, so the owner answers it on its card.' }
    const r = o.tell(item.thread, text, { what: item.what, ...quote !== undefined && { quote }, ...onComputer && { onComputer } })
    if ('refused' in r) return r
    o.ledgers.add('waiting', ['answered', item.thread, '', item.what])
    return r.held ? { text: `Saved. ${o.placeOf(item.thread)} is open in your terminal, and gets it when you close it there.`, held: true } : { text: `Answered in ${o.placeOf(item.thread)}.` }
  }
  const say = async (item: Item, action: 'send' | 'skip', label?: string): Promise<string> => {
    const r = await perform(item, action, label)
    return 'text' in r ? r.text : r.refused.startsWith('Not posted') ? r.refused : `Not done: ${r.refused}`
  }
  const grantsTrust = (item: Item) => openWaiting(o.ledgers.text('waiting')).some(w => w.thread === item.thread && w.what === item.what && w.kind)
  return {
    async act(c: { action: 'send' | 'skip'; n: number }): Promise<string> {
      const shown = (o.store.load('inbox') ?? []) as Item[]
      const { item, refused } = inboxPick(shown, o.ledgers.text('waiting'), c)
      if (!item) return `Not done: ${refused}.`
      return say(item, c.action, String(c.n))
    },
    async actOn(c: InboxAct, quote?: string, onComputer?: true): Promise<Answer> {
      if (c.action === 'reopen') return o.reopen({ thread: c.thread, what: c.what ?? '' })
      const item = inboxItem(o.ledgers.text('waiting'), c.thread, c.when, c.what)
      if (!item) return { refused: 'That item is already answered or gone.' }
      if (c.action === 'send' && !item.draft) return { refused: 'This item has no draft. Answer it in its thread.' }
      return c.action === 'answer' ? answer(item, c.text, quote, onComputer) : perform(item, c.action)
    },
  }
}
