import { MAIN_CHAT } from './conversations.ts'

type Thread = { key: string; connector?: string | undefined; state: string; replyAt?: number | undefined; failed?: boolean | undefined; muted?: boolean | undefined }
export type Look = { threads: Thread[]; waiting: { when: string; thread: string }[]; cards: { id: string; key: string }[] }
export type PhoneAlert = { title: string; body: string; open: string; loud: boolean }
type Ask = { since: number; told: boolean }
type Work = { since: number; replyAt: number }
export type Watched = { asks: Map<string, Ask>; work: Map<string, Work> }

const ANSWERED_AT_THE_COMPUTER_MS = 20_000
const LONG_WORK_MS = 30_000
const BUSY = new Set(['working', 'starting', 'queued', 'held'])
const DM_WITH_KAGE = /^D[A-Z0-9]+:$/

export const ALERT_SAYS = {
  ask: { title: 'Kage has a question', body: 'Your answer is needed to continue.', loud: true },
  card: { title: 'Kage needs your yes', body: 'Review the request in Kage.', loud: true },
  failed: { title: 'Kage stopped on a failed step', body: 'Check the failed step in this chat.', loud: true },
  finished: { title: 'Kage finished a task', body: 'Open the chat to read it.', loud: false },
} as const

const chatOf = (key: string) => DM_WITH_KAGE.test(key) ? MAIN_CHAT : key
const inTheApp = (t: Thread) => t.key === MAIN_CHAT || t.connector === 'mac' || t.key.startsWith('mac:')

function openAsks({ waiting, cards }: Look) {
  return [
    ...waiting.map(w => ({ id: `ask ${w.thread} ${w.when}`, open: chatOf(w.thread), says: ALERT_SAYS.ask })),
    ...cards.map(c => ({ id: `card ${c.id}`, open: chatOf(c.key), says: ALERT_SAYS.card })),
  ]
}

function ended(before: Watched, thread: Thread, now: number): PhoneAlert[] {
  const work = before.work.get(thread.key), open = chatOf(thread.key)
  if (!work || BUSY.has(thread.state) || thread.state === 'asking') return []
  if (thread.failed) return [{ ...ALERT_SAYS.failed, open }]
  const said = (thread.replyAt ?? 0) > work.replyAt, long = now - work.since >= LONG_WORK_MS
  return said && long && inTheApp(thread) ? [{ ...ALERT_SAYS.finished, open }] : []
}

export function phoneAlerts(before: Watched | undefined, look: Look, now: number): { next: Watched; send: PhoneAlert[] } {
  const muted = new Set(look.threads.filter(t => t.muted).map(t => t.key))
  const heard = (open: string) => !muted.has(open)
  const asks = new Map<string, Ask>(), send: PhoneAlert[] = []
  for (const { id, open, says } of openAsks(look)) {
    const known = before ? before.asks.get(id) ?? { since: now, told: false } : { since: now, told: true }
    const due = !known.told && now - known.since >= ANSWERED_AT_THE_COMPUTER_MS
    if (due && heard(open)) send.push({ ...says, open })
    asks.set(id, { ...known, told: known.told || due })
  }
  const work = new Map(look.threads.filter(t => BUSY.has(t.state)).map(t => [t.key, before?.work.get(t.key) ?? { since: now, replyAt: t.replyAt ?? 0 }]))
  if (before) send.push(...look.threads.flatMap(t => ended(before, t, now)).filter(a => heard(a.open)))
  return { next: { asks, work }, send }
}
