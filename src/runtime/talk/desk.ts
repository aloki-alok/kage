import { setTimeout as sleep } from 'node:timers/promises'
import { isSlackThreadKey } from '../../core/conversations.ts'
import type { AppCard, ChatEntry } from '../../core/app-contract.ts'
import { finished, spokenTask } from '../../core/talk.ts'

export type AskHub = <T>(question: object) => Promise<T & { refused?: string }>
type Page = { session: string; entries: ChatEntry[]; next: number }
export type News = { texts: string[]; cards: AppCard[] }
export type Desk = { recent: ChatEntry[]; hand: (task: string, heard: string) => Promise<string>; news: (signal: AbortSignal) => Promise<News | undefined> }

const endedWait = (e: Error) => { if (e.name !== 'AbortError') throw e }
const BUSY = new Set(['asking', 'working', 'starting', 'queued', 'held'])

export async function openDesk(ask: AskHub, first: string, everyMs = 1_000): Promise<Desk> {
  let key = first, session = '', next = 0
  let fresh: ChatEntry[] = [], told = false, since = Date.now()
  const shown = new Set<string>()
  const page = async (after?: number) => {
    const got = await ask<Page>({ type: 'chat', key, ...after !== undefined && { after } })
    if (got.refused) throw new Error(got.refused)
    return got
  }
  const cards = async () => (await ask<{ rows?: AppCard[] }>({ type: 'cards' })).rows?.filter(c => c.key === key && c.at >= since && !shown.has(c.id)) ?? []
  const working = async () => {
    const rows = (await ask<{ rows?: { key: string; state: string }[] }>({ type: 'threads' })).rows ?? []
    return BUSY.has(rows.find(r => r.key === key)?.state ?? 'closed')
  }

  const now = await page()
  session = now.session
  next = now.next

  async function look(): Promise<News | undefined> {
    const seen = await page(next), same = seen.session === session
    const got = same ? seen : await page(0)
    session = got.session
    next = got.next
    fresh.push(...same ? got.entries : got.entries.filter(e => e.at >= since))
    const open = await cards()
    for (const c of open) shown.add(c.id)
    const done = finished(fresh, fresh.length > 0 && await working(), told), { texts } = done
    fresh = done.rest
    told = done.told
    return texts.length || open.length ? { texts, cards: open } : undefined
  }

  return {
    recent: now.entries,
    async hand(task, heard) {
      const sentAt = Date.now()
      const type = isSlackThreadKey(key) ? 'discuss' : 'tell'
      const sent = await ask<{ key?: string }>({ type, key, text: spokenTask(task, heard), via: 'app' })
      if (sent.refused) throw new Error(sent.refused)
      if (sent.key && sent.key !== key) { key = sent.key; session = ''; next = 0; fresh = []; told = false; since = sentAt }
      return key
    },
    async news(signal) {
      while (!signal.aborted) {
        const got = await look()
        if (got) return got
        await sleep(everyMs, undefined, { signal }).catch(endedWait)
      }
    },
  }
}
