import { MAIN_CHAT } from './conversations.ts'

type Thread = { title?: string; topic?: string; place?: string; preview?: string; key: string; connector?: string | undefined; state: string; replyAt?: number | undefined; failed?: boolean | undefined; muted?: boolean | undefined }
type Card = { id: string; key: string; title?: string; tool?: string; preview?: string }
export type Look = { threads: Thread[]; waiting: { when: string; thread: string; what?: string; alertQuestion?: string }[]; cards: Card[] }

const WITH_STEPS = new Set(['git', 'gh', 'docker', 'kubectl', 'systemctl', 'npm', 'pnpm', 'yarn', 'bun', 'cargo', 'brew', 'terraform', 'kage'])

function programOf(command: string) {
  const bare = command.trim().replace(/^(?:\w+=[^\s'"\\$`(]*\s+)+/, '').replace(/^sudo\s+/, '')
  const [path = '', step = ''] = bare.split(/\s+/), program = path.split('/').at(-1)!
  if (!/^[\w./-]+$/.test(path) || path.startsWith('-') || !program) return 'a command'
  return WITH_STEPS.has(program) && /^[a-z][a-z-]*$/.test(step) ? `${program} ${step}` : program
}

export function cardRequest({ tool, title: raw = '', preview = '' }: Card) {
  const title = raw.trim()
  if (tool === 'Bash' && preview.trim().startsWith(title)) return `Run ${programOf(preview)}`
  return title || (tool ? `Use ${tool}` : '')
}

export type PhoneAlert = { open: string; ask?: string } & (
  | { kind: 'ask'; question: string }
  | { kind: 'card'; request: string }
  | { kind: 'failed' | 'reply'; thread: Thread }
)
type Ask = { since: number; seen: number; told: boolean }
type Work = { since: number; replyAt: number }
export type Watched = { at: number; asks: Map<string, Ask>; work: Map<string, Work>; failures: Map<string, number> }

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
    ...waiting.map(w => ({ id: `ask ${w.thread} ${w.when}`, open: chatOf(w.thread), kind: 'ask' as const, question: w.alertQuestion ?? w.what ?? '' })),
    ...cards.map(c => ({ id: `card ${c.id}`, open: chatOf(c.key), kind: 'card' as const, request: cardRequest(c) })),
  ]
}

function ended(work: Work | undefined, thread: Thread, now: number): PhoneAlert | undefined {
  const open = chatOf(thread.key)
  if (!work || ON_ITS_WAY.has(thread.state)) return undefined
  if (thread.failed) return { kind: 'failed', thread, open }
  if (thread.state === 'closed') return undefined
  const said = (thread.replyAt ?? 0) > work.replyAt, long = now - work.since >= LONG_WORK_MS
  return said && long && inTheApp(thread) ? { kind: 'reply', thread, open } : undefined
}

function stillOn(work: Work | undefined, thread: Thread, now: number): Work | undefined {
  if (BUSY.has(thread.state)) return work ?? { since: now, replyAt: thread.replyAt ?? 0 }
  return work && COMES_BACK.has(thread.state) ? { ...work, replyAt: thread.replyAt ?? work.replyAt } : undefined
}

export const stillAsks = (watched: Watched, id: string) => watched.asks.get(id)?.seen === watched.at

export function phoneAlerts(before: Watched | undefined, look: Look, now: number): { next: Watched; send: PhoneAlert[] } {
  const muted = new Set(look.threads.filter(t => t.muted).map(t => t.key))
  const heard = (open: string) => !muted.has(open)
  const asks = new Map(before ? [...before.asks].filter(([, ask]) => before.at - ask.seen < OLD_NEWS_MS) : []), send: PhoneAlert[] = []
  const working = before && now - before.at < OLD_NEWS_MS ? before.work : new Map<string, Work>(), work: Watched['work'] = new Map(), failures: Watched['failures'] = new Map()
  const open = openAsks(look), waitsForYou = new Set(open.map(ask => ask.open))
  for (const { id, open: chat, ...says } of open) {
    const known = asks.get(id) ?? { since: now, told: !before }
    const due = !known.told && now - known.since >= ANSWERED_AT_THE_COMPUTER_MS
    if (due && heard(chat)) send.push({ ...says, open: chat, ask: id })
    asks.set(id, { since: known.since, seen: now, told: known.told || due })
  }
  for (const thread of look.threads) {
    const t = waitsForYou.has(chatOf(thread.key)) && !BUSY.has(thread.state) ? { ...thread, state: 'asking' } : thread
    const known = working.get(t.key), on = stillOn(known, t, now), words = t.replyAt ?? 0
    const again = t.failed === true && before?.failures.get(t.key) === words, alert = again ? undefined : ended(known, t, now)
    if (on) work.set(t.key, on)
    if (again || (t.failed && alert)) failures.set(t.key, words)
    if (alert && heard(alert.open)) send.push(alert)
  }
  return { next: { at: now, asks, work, failures }, send }
}
