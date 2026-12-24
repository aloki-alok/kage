import { askState, GUESS_SHOWN_MS } from './ledgers.ts'

export type PullState = 'open' | 'closed' | 'merged'

const SURE_SHOWN_MS = 3 * 86_400_000
const PULL = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/

export const pullLink = (text: string | undefined) => text ? PULL.exec(text)?.[0] : undefined

export function handledAsks(tsv: string, now: number, withinMs?: number) {
  return askState(tsv).handled.filter(h => !(now - Date.parse(h.handledAt) >= (withinMs ?? (h.sure ? SURE_SHOWN_MS : GUESS_SHOWN_MS)))).sort((a, b) => b.handledAt.localeCompare(a.handledAt))
}

export function handledRows(tsv: string, placeOf: (thread: string) => string, now: number) {
  return handledAsks(tsv, now).map(({ when, thread, what, link, why, sure, handledAt }) => ({ when, thread, place: placeOf(thread), what, link, why, sure, handledAt }))
}
