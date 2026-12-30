import { setTimeout as sleep } from 'node:timers/promises'
import { isSlackThreadKey } from '../../core/conversations.ts'
import type { AppCard, ChatEntry } from '../../core/app-contract.ts'
import { ago } from '../../core/board.ts'
import { finished, sessionLine, spokenTask, talkSessions, type SessionLine, type SessionRow, type TalkOpen } from '../../core/talk.ts'

export type AskHub = <T>(question: object) => Promise<T & { refused?: string }>
type Page = { session: string; entries: ChatEntry[]; next: number }
export type News = { texts: string[]; cards: AppCard[]; moved?: string[]; progress?: string[] }
export type Desk = {
  recent: ChatEntry[]
  open: TalkOpen
  sessions: () => SessionLine[]
  learn: (word: string) => Promise<void>
  hand: (task: string, heard: string, to?: number) => Promise<{ key: string; place?: string; held?: true }>
  news: (signal: AbortSignal) => Promise<News | undefined>
}

const endedWait = (e: Error) => { if (e.name !== 'AbortError') throw e }
const BUSY = new Set(['asking', 'working', 'starting', 'queued', 'held'])
const SESSIONS_EVERY_MS = 15_000
const PROGRESS = { firstMs: 8_000, againMs: 40_000 }
const STEPS_TOLD = 3

const rowsOf = async (ask: AskHub) => (await ask<{ rows?: SessionRow[] }>({ type: 'threads' })).rows ?? []

async function pageOf(ask: AskHub, key: string, after?: number) {
  const got = await ask<Page>({ type: 'chat', key, ...after !== undefined && { after } })
  if (got.refused) throw new Error(got.refused)
  return got
}

const sameWords = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()

function stepsOf(pace: typeof PROGRESS) {
  const running = new Map<string, string>()
  let handed: { heard: string; at: number }[] = [], done: string[] = [], due: number | undefined
  const clear = () => { running.clear(); done = []; due = undefined }

  function began(e: ChatEntry) {
    const mine = e.kind === 'asked' ? handed.find(h => sameWords(h.heard, e.text)) : undefined
    clear()
    if (!mine) return
    handed = handed.filter(h => h !== mine)
    due = mine.at + pace.firstMs
  }

  function stepped(e: ChatEntry) {
    if (e.kind === 'step') running.set(e.id, e.title || e.tool)
    const title = e.kind === 'result' ? running.get(e.of) : undefined
    if (e.kind !== 'result' || !title) return
    running.delete(e.of)
    done.push(`${e.failed ? 'Failed' : 'Finished'}: ${title}`)
  }

  return {
    handed: (heard: string) => { handed.push({ heard, at: Date.now() }) },
    answered() { done = []; if (due !== undefined) due = Date.now() + pace.againMs },
    clear,
    see(entries: readonly ChatEntry[]) {
      for (const e of entries) {
        if (e.kind === 'asked' || e.kind === 'wake') began(e)
        else if (due !== undefined) stepped(e)
      }
    },
    due: () => due !== undefined && Date.now() >= due && done.length + running.size > 0,
    take() {
      const told = [...done.slice(-STEPS_TOLD), ...[...running.values()].slice(-1).map(t => `Running now: ${t}`)]
      done = []
      due = Date.now() + pace.againMs
      return told
    },
  }
}

function watched(ask: AskHub, key: string, o: { since: number; session?: string; next?: number; place?: string; pace: typeof PROGRESS }) {
  let { session = '', next = 0 } = o, fresh: ChatEntry[] = [], told = false
  const steps = stepsOf(o.pace)
  const working = async () => BUSY.has((await rowsOf(ask)).find(r => r.key === key)?.state ?? 'closed')
  return {
    key, since: o.since, place: o.place, handed: steps.handed,
    async progress(): Promise<string[]> {
      if (!steps.due()) return []
      if (await working()) return steps.take()
      steps.clear()
      return []
    },
    async look(): Promise<string[]> {
      const seen = await pageOf(ask, key, next), same = seen.session === session
      const got = same ? seen : await pageOf(ask, key, 0)
      session = got.session
      next = got.next
      const added = same ? got.entries : got.entries.filter(e => e.at >= o.since)
      fresh.push(...added)
      steps.see(added)
      const done = finished(fresh, fresh.length > 0 && await working(), told)
      fresh = done.rest
      told = done.told
      if (done.texts.length) steps.answered()
      return o.place ? done.texts.map(t => `(from the session "${o.place}") ${t}`) : done.texts
    },
  }
}

type Waits = { what: string; place?: string; when?: string }
function waitingLine({ what, place, when }: Waits): string {
  const asked = Date.parse(when ?? ''), facts = [place && `in ${place}`, !Number.isNaN(asked) && `asked ${ago(Date.now() - asked)} ago`].filter(Boolean)
  return facts.length ? `${what} (${facts.join(', ')})` : what
}

async function whatIsOpen(ask: AskHub): Promise<TalkOpen> {
  const rows = async <T>(type: string) => (await ask<{ rows?: T[] }>({ type })).rows ?? []
  const [waiting, cards, connectors] = await Promise.allSettled([rows<Waits>('waiting'), rows<AppCard>('cards'), rows<{ name: string; state: string }>('connectors')])
  const got = <T>(list: PromiseSettledResult<T[]>) => list.status === 'fulfilled' ? list.value : []
  return {
    waiting: got(waiting).toSorted((a, b) => (b.when ?? '').localeCompare(a.when ?? '')).map(waitingLine),
    cards: got(cards).map(c => c.title),
    reaches: got(connectors).filter(c => c.state === 'on').map(c => c.name),
  }
}

async function openSessions(ask: AskHub, o: { here: () => string; everyMs: number }) {
  const numbers = new Map<string, number>()
  const states = new Map<string, string>(), moved = new Map<string, string>()
  let list: ReturnType<typeof talkSessions> = [], readAt = 0
  async function refresh() {
    if (Date.now() - readAt < o.everyMs) return
    readAt = Date.now()
    const rows = await rowsOf(ask)
    list = talkSessions(rows, readAt)
    for (const s of list) {
      const now = rows.find(r => r.key === s.key)?.state ?? '', before = states.get(s.key)
      if (before !== undefined && before !== now && now === 'asking') moved.set(s.key, sessionLine({ ...s, here: false }))
      states.set(s.key, now)
    }
    for (const s of list) if (!numbers.has(s.key)) numbers.set(s.key, numbers.size + 1)
  }
  await refresh()
  return {
    refresh,
    takeMoved(followed: (key: string) => boolean) {
      const lines = [...moved].flatMap(([key, line]) => followed(key) ? [] : [line])
      moved.clear()
      return lines
    },
    lines: () => list.map(s => ({ n: numbers.get(s.key)!, text: sessionLine({ ...s, here: s.key === o.here() }) })),
    at(n: number) {
      const key = [...numbers].find(([, number]) => number === n)?.[0]
      if (!key) throw new Error('that session is not in the list')
      return { key, place: list.find(s => s.key === key)?.title ?? 'another session' }
    },
  }
}

export async function openDesk(ask: AskHub, first: string, onComputer: true | undefined, everyMs = 1_000, sessionsMs = SESSIONS_EVERY_MS, pace = PROGRESS): Promise<Desk> {
  const began = Date.now()
  let home = first
  const [now, sessions, open] = await Promise.all([pageOf(ask, first), openSessions(ask, { here: () => home, everyMs: sessionsMs }), whatIsOpen(ask)])
  const chats = new Map([[first, watched(ask, first, { since: began, session: now.session, next: now.next, pace })]])
  const shown = new Set<string>()
  let texts: string[] = []

  async function look(): Promise<News | undefined> {
    const looked = await Promise.allSettled([...chats.values()].map(async chat => { texts.push(...await chat.look()) }))
    const failed = looked.find(l => l.status === 'rejected')
    if (failed && !texts.length) throw failed.reason
    const rows = (await ask<{ rows?: AppCard[] }>({ type: 'cards' })).rows ?? []
    const cards = rows.filter(c => !shown.has(c.id) && c.at >= (chats.get(c.key)?.since ?? Infinity))
    for (const c of cards) shown.add(c.id)
    const quiet = !texts.length && !cards.length
    const progress = quiet ? (await Promise.all([...chats.values()].map(chat => chat.progress()))).flat() : []
    const moved = sessions.takeMoved(key => chats.has(key)), got = { texts, cards, ...moved.length && { moved }, ...progress.length && { progress } }
    texts = []
    return got.texts.length || cards.length || moved.length || progress.length ? got : undefined
  }

  return {
    recent: now.entries,
    open,
    sessions: sessions.lines,
    async learn(word) {
      const { refused } = await ask<object>({ type: 'profile', action: 'set', key: 'words', value: word })
      if (refused) throw new Error(refused)
    },
    async hand(task, heard, to) {
      const since = Date.now(), other = to === undefined ? undefined : sessions.at(to)
      const target = other?.key ?? home, place = target === home ? undefined : other?.place
      const sent = await ask<{ key?: string; held?: true }>({ type: isSlackThreadKey(target) ? 'discuss' : 'tell', key: target, text: spokenTask(task, heard), ...onComputer && { onComputer }, via: 'app' })
      if (sent.refused) throw new Error(sent.refused)
      const key = sent.key ?? target
      if (!place && key !== home) { chats.delete(home); home = key }
      if (!chats.has(key)) chats.set(key, watched(ask, key, { since, place, pace }))
      chats.get(key)!.handed(heard)
      return { key, ...place && { place }, ...sent.held && { held: true } }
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
