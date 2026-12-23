import { setTimeout as sleep } from 'node:timers/promises'
import { isSlackThreadKey } from '../../core/conversations.ts'
import type { AppCard, ChatEntry } from '../../core/app-contract.ts'
import { finished, sessionLine, spokenTask, talkSessions, type SessionLine, type SessionRow } from '../../core/talk.ts'

export type AskHub = <T>(question: object) => Promise<T & { refused?: string }>
type Page = { session: string; entries: ChatEntry[]; next: number }
export type News = { texts: string[]; cards: AppCard[] }
export type Desk = {
  recent: ChatEntry[]
  sessions: () => SessionLine[]
  hand: (task: string, heard: string, to?: number) => Promise<{ key: string; place?: string }>
  news: (signal: AbortSignal) => Promise<News | undefined>
}

const endedWait = (e: Error) => { if (e.name !== 'AbortError') throw e }
const BUSY = new Set(['asking', 'working', 'starting', 'queued', 'held'])
const SESSIONS_EVERY_MS = 15_000

const rowsOf = async (ask: AskHub) => (await ask<{ rows?: SessionRow[] }>({ type: 'threads' })).rows ?? []

async function pageOf(ask: AskHub, key: string, after?: number) {
  const got = await ask<Page>({ type: 'chat', key, ...after !== undefined && { after } })
  if (got.refused) throw new Error(got.refused)
  return got
}

function watched(ask: AskHub, key: string, o: { since: number; session?: string; next?: number; place?: string }) {
  let { session = '', next = 0 } = o, fresh: ChatEntry[] = [], told = false
  const working = async () => BUSY.has((await rowsOf(ask)).find(r => r.key === key)?.state ?? 'closed')
  return {
    key, since: o.since, place: o.place,
    async look(): Promise<string[]> {
      const seen = await pageOf(ask, key, next), same = seen.session === session
      const got = same ? seen : await pageOf(ask, key, 0)
      session = got.session
      next = got.next
      fresh.push(...same ? got.entries : got.entries.filter(e => e.at >= o.since))
      const done = finished(fresh, fresh.length > 0 && await working(), told)
      fresh = done.rest
      told = done.told
      return o.place ? done.texts.map(t => `(from the session "${o.place}") ${t}`) : done.texts
    },
  }
}

async function openSessions(ask: AskHub, here: () => string) {
  const numbers = new Map<string, number>()
  let list: ReturnType<typeof talkSessions> = [], readAt = 0
  async function refresh() {
    if (Date.now() - readAt < SESSIONS_EVERY_MS) return
    readAt = Date.now()
    list = talkSessions(await rowsOf(ask), readAt)
    for (const s of list) if (!numbers.has(s.key)) numbers.set(s.key, numbers.size + 1)
  }
  await refresh()
  return {
    refresh,
    lines: () => list.map(s => ({ n: numbers.get(s.key)!, text: sessionLine({ ...s, here: s.key === here() }) })),
    at(n: number) {
      const key = [...numbers].find(([, number]) => number === n)?.[0]
      if (!key) throw new Error('that session is not in the list')
      return { key, place: list.find(s => s.key === key)?.title ?? 'another session' }
    },
  }
}

export async function openDesk(ask: AskHub, first: string, everyMs = 1_000): Promise<Desk> {
  const began = Date.now()
  let home = first
  const [now, sessions] = await Promise.all([pageOf(ask, first), openSessions(ask, () => home)])
  const chats = new Map([[first, watched(ask, first, { since: began, session: now.session, next: now.next })]])
  const shown = new Set<string>()
  let texts: string[] = []

  async function look(): Promise<News | undefined> {
    const looked = await Promise.allSettled([...chats.values()].map(async chat => { texts.push(...await chat.look()) }))
    const failed = looked.find(l => l.status === 'rejected')
    if (failed && !texts.length) throw failed.reason
    const rows = (await ask<{ rows?: AppCard[] }>({ type: 'cards' })).rows ?? []
    const cards = rows.filter(c => !shown.has(c.id) && c.at >= (chats.get(c.key)?.since ?? Infinity))
    for (const c of cards) shown.add(c.id)
    const got = { texts, cards }
    texts = []
    return got.texts.length || cards.length ? got : undefined
  }

  return {
    recent: now.entries,
    sessions: sessions.lines,
    async hand(task, heard, to) {
      const since = Date.now(), other = to === undefined ? undefined : sessions.at(to)
      const target = other?.key ?? home, place = target === home ? undefined : other?.place
      const sent = await ask<{ key?: string }>({ type: isSlackThreadKey(target) ? 'discuss' : 'tell', key: target, text: spokenTask(task, heard), via: 'app' })
      if (sent.refused) throw new Error(sent.refused)
      const key = sent.key ?? target
      if (!place && key !== home) { chats.delete(home); home = key }
      if (!chats.has(key)) chats.set(key, watched(ask, key, { since, place }))
      return { key, ...place && { place } }
    },
    async news(signal) {
      while (!signal.aborted) {
        const got = await look()
        if (got) return got
        await sessions.refresh()
        await sleep(everyMs, undefined, { signal }).catch(endedWait)
      }
    },
  }
}
