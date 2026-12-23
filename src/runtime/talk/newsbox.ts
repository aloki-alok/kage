import type { Desk, News } from './desk.ts'

type Kept = News & { unheard?: boolean; tries?: number }

const MOST_TRIES = 3

const joined = (older: Kept | undefined, newer: Kept | undefined): Kept | undefined =>
  older && newer ? { ...older, texts: [...older.texts, ...newer.texts], cards: [...older.cards, ...newer.cards], moved: [...older.moved ?? [], ...newer.moved ?? []] } : older ?? newer

export function newsBox(ask: Desk['news']) {
  let untold: Kept | undefined, telling: Kept | undefined
  let back = new AbortController()
  return {
    async arrived(signal: AbortSignal, waitMs: number) {
      const got = untold ? undefined : await ask(AbortSignal.any([signal, back.signal, AbortSignal.timeout(waitMs)]))
      untold = joined(untold, got)
      return untold !== undefined
    },
    take() {
      telling = untold
      untold = undefined
      return telling
    },
    notTold() {
      const tries = (telling?.tries ?? 0) + 1
      if (telling && tries < MOST_TRIES) untold = joined({ ...telling, tries }, untold)
      telling = undefined
    },
    ownerSpoke(o: { heardNone: boolean }) {
      if (o.heardNone && telling) {
        untold = joined({ ...telling, unheard: true }, untold)
        back.abort()
        back = new AbortController()
      }
      telling = undefined
    },
  }
}
