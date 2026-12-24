import { askState, type openWaiting } from './ledgers.ts'

export type PullState = 'open' | 'closed' | 'merged'
type Waiting = ReturnType<typeof openWaiting>[number]

const SHOWN_MS = 3 * 86_400_000
const PULL = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/

export const pullLink = (text: string | undefined) => text ? PULL.exec(text)?.[0] : undefined

export function handledAsks(tsv: string, now: number, withinMs = SHOWN_MS) {
  return askState(tsv).handled.filter(h => !(now - Date.parse(h.handledAt) >= withinMs)).sort((a, b) => b.handledAt.localeCompare(a.handledAt))
}

export function handledRows(tsv: string, placeOf: (thread: string) => string, now: number) {
  return handledAsks(tsv, now).map(({ when, thread, what, link, why, sure, handledAt }) => ({ when, thread, place: placeOf(thread), what, link, why, sure, handledAt }))
}

export function pullNamed(ask: Waiting): { url: string; sure: boolean } | undefined {
  const waitsOn = pullLink(ask.pull), url = waitsOn ?? pullLink(ask.what) ?? pullLink(ask.draft)
  return url ? { url, sure: waitsOn !== undefined } : undefined
}
