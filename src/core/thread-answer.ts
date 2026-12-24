import { saidAlways, saidInCompany, saidToKage } from './yes-words.ts'

type Card = { id: string; key: string }
type Answer = { id: string; behavior: 'allow' | 'deny'; always?: true }

export function threadCardAnswer(cards: Card[], chat: string, thread: string, text: string, tagged = false): Answer | undefined {
  const mine = cards.filter(c => c.key === `${chat}:${thread}`)
  const plain = text.trim().replace(/\s+/g, ' ')
  if (mine.length !== 1) return undefined
  const id = mine[0]!.id
  if (saidAlways(plain)) return { id, behavior: 'allow', always: true }
  const said = saidInCompany(plain) ?? (tagged ? saidToKage(plain) : undefined)
  return said && { id, behavior: said === 'yes' ? 'allow' : 'deny' }
}

export const threadVerdicts = (o: { cards: () => Card[]; asked: (thread: string) => boolean; verdict: (id: string, behavior: Answer['behavior'], always?: true) => boolean }) =>
  (chat: string, thread: string, text: string, tagged?: boolean): Answer['behavior'] | undefined => {
    if (o.asked(`${chat}:${thread}`)) return undefined
    const a = threadCardAnswer(o.cards(), chat, thread, text, tagged)
    return a && o.verdict(a.id, a.behavior, a.always) ? a.behavior : undefined
  }

const SLACK_THREAD = /^([A-Z0-9]+):(\d+\.\d+)$/

export function cardInThread(o: { key: string; ownerThread: boolean; sender?: string }): { channel: string; thread_ts: string } | undefined {
  const m = SLACK_THREAD.exec(o.key)
  return m && o.ownerThread && o.sender !== 'owner' ? { channel: m[1]!, thread_ts: m[2]! } : undefined
}

export const cardLine = (tool: string) =>
  `Waiting on the owner's yes to run ${tool.replace(/^mcp__/, '').replaceAll('__', ' ').replaceAll('_', ' ')}. The card is in their DM. Owner: write \`go ahead\` here to run it, or \`don't run it\`.`
