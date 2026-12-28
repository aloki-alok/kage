import { openWaiting } from './ledgers.ts'
import { oneLine } from './text.ts'

type Item = { thread: string; link: string; what: string; draft: string; like?: string; when: string }
type Command = { action: 'send' | 'skip'; n: number }
type More = { action: 'more'; n?: number }
export type InboxCommand = Command | More

export function inboxItems(waitingTsv: string): Item[] {
  return openWaiting(waitingTsv).sort((a, b) => b.when.localeCompare(a.when))
    .map(i => ({ thread: i.thread, link: i.link, what: i.what, draft: i.draft ?? '', ...i.like && { like: i.like }, when: i.when }))
}

export function inboxNote(items: Item[], placeOf: (thread: string) => string, most = items.length): string | undefined {
  if (!items.length) return undefined
  const lines = items.slice(0, most).map((i, n) => {
    const place = i.link ? `<${i.link}|${placeOf(i.thread)}>` : placeOf(i.thread)
    return [`${n + 1}. ${place}: ${oneLine(i.what)}`, ...i.draft ? [`   Draft: ${oneLine(i.draft)}`] : [], ...i.like ? [`   Like your reply: "${oneLine(i.like)}"`] : []].join('\n')
  })
  const firstDraft = items.findIndex(i => i.draft) + 1
  const how = [firstDraft && `\`send ${firstDraft}\` posts that draft in its thread as Kage`, `\`skip ${items.length}\` drops an item`].filter(Boolean).join(', and ')
  return [`*Waiting on you (${items.length})*`, ...lines, ...items.length > most ? [`and ${items.length - most} older`] : [], `Reply here: ${how}.`].join('\n')
}

export function inboxCommand(text: string): InboxCommand | undefined {
  const more = /^more(?: ([1-9]\d?))?\.?$/i.exec(text.trim())
  if (more) return { action: 'more', ...more[1] && { n: Number(more[1]) } }
  const m = /^(send|skip) ([1-9]\d?)\.?$/i.exec(text.trim())
  return m ? { action: m[1]!.toLowerCase() as Command['action'], n: Number(m[2]) } : undefined
}

export type InboxAct = { thread: string; when: string; what?: string } & ({ action: 'send' | 'skip' | 'reopen' } | { action: 'answer'; text: string })

export function inboxActOf(m: Record<string, unknown>): InboxAct | undefined {
  const { thread, when, what, action, text } = m
  if (typeof thread !== 'string' || typeof when !== 'string') return undefined
  const item = { thread, when, ...typeof what === 'string' && { what } }
  if (action === 'send' || action === 'skip' || (action === 'reopen' && typeof what === 'string')) return { ...item, action }
  return action === 'answer' && typeof text === 'string' && text.trim() ? { ...item, action, text: text.trim() } : undefined
}

export function inboxItem(waitingTsv: string, thread: string, when: string, what?: string): Item | undefined {
  return inboxItems(waitingTsv).find(i => i.thread === thread && i.when === when && (what === undefined || i.what === what))
}

export function inboxPick(shown: Item[], waitingTsv: string, c: Command): { item?: Item; refused?: string } {
  const item = shown[c.n - 1]
  if (!item) return { refused: `no item ${c.n} in the last inbox` }
  if (!openWaiting(waitingTsv).some(i => i.thread === item.thread && i.when === item.when)) return { refused: `item ${c.n} is already answered` }
  if (c.action === 'send' && !item.draft) return { refused: `item ${c.n} has no draft. Answer it in its thread` }
  return { item }
}
