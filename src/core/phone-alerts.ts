import { MAIN_CHAT } from './conversations.ts'

type Thread = { key: string; connector?: string | undefined; state: string; replyAt?: number | undefined; failed?: boolean | undefined; muted?: boolean | undefined }
export type Look = { threads: Thread[]; waiting: { when: string; thread: string }[]; cards: { id: string; key: string }[] }
export type PhoneAlert = { title: string; body: string; open: string; loud: boolean; ask?: string }
type Ask = { since: number; seen: number; told: boolean }
type Work = { since: number; replyAt: number }
export type Watched = { at: number; asks: Map<string, Ask>; work: Map<string, Work> }

const ANSWERED_AT_THE_COMPUTER_MS = 20_000
const LONG_WORK_MS = 30_000
const OLD_NEWS_MS = 5 * 60_000
const BUSY = new Set(['working', 'starting', 'queued', 'held'])
const ON_ITS_WAY = new Set([...BUSY, 'asking'])
const COMES_BACK = new Set(['asking', 'watching'])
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

function ended(work: Work | undefined, thread: Thread, now: number): PhoneAlert[] {
  const open = chatOf(thread.key)
  if (!work || ON_ITS_WAY.has(thread.state)) return []
  if (thread.failed) return [{ ...ALERT_SAYS.failed, open }]
  if (thread.state === 'closed') return []
  const said = (thread.replyAt ?? 0) > work.replyAt, long = now - work.since >= LONG_WORK_MS
  return said && long && inTheApp(thread) ? [{ ...ALERT_SAYS.finished, open }] : []
}

function stillOn(work: Work | undefined, thread: Thread, now: number): Work | undefined {
  if (BUSY.has(thread.state)) return work ?? { since: now, replyAt: thread.replyAt ?? 0 }
  if (thread.failed && thread.state === 'watching') return undefined
  return work && COMES_BACK.has(thread.state) ? { ...work, replyAt: thread.replyAt ?? work.replyAt } : undefined
}

export const stillAsks = (watched: Watched, id: string) => watched.asks.get(id)?.seen === watched.at

export function phoneAlerts(before: Watched | undefined, look: Look, now: number): { next: Watched; send: PhoneAlert[] } {
  const muted = new Set(look.threads.filter(t => t.muted).map(t => t.key))
  const heard = (open: string) => !muted.has(open)
  const asks = new Map(before ? [...before.asks].filter(([, ask]) => before.at - ask.seen < OLD_NEWS_MS) : []), send: PhoneAlert[] = []
  const working = before && now - before.at < OLD_NEWS_MS ? before.work : new Map<string, Work>(), work: Watched['work'] = new Map()
  for (const { id, open, says } of openAsks(look)) {
    const known = asks.get(id) ?? { since: now, told: !before }
    const due = !known.told && now - known.since >= ANSWERED_AT_THE_COMPUTER_MS
    if (due && heard(open)) send.push({ ...says, open, ask: id })
    asks.set(id, { since: known.since, seen: now, told: known.told || due })
  }
  for (const t of look.threads) {
    const known = working.get(t.key), on = stillOn(known, t, now)
    if (on) work.set(t.key, on)
    send.push(...ended(known, t, now).filter(a => heard(a.open)))
  }
  return { next: { at: now, asks, work }, send }
}
