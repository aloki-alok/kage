import type { Desk, News } from './desk.ts'

type Kept = News & { unheard?: boolean; tries?: number }

const MOST_TRIES = 3

const joined = (older: Kept | undefined, newer: Kept | undefined): Kept | undefined =>
  older && newer ? { ...older, texts: [...older.texts, ...newer.texts], cards: [...older.cards, ...newer.cards], moved: [...older.moved ?? [], ...newer.moved ?? []], progress: older.texts.length || newer.texts.length ? undefined : newer.progress ?? older.progress } : older ?? newer

const tellsMore = ({ texts, cards, moved }: Kept) => texts.length + cards.length + (moved?.length ?? 0) > 0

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
    add(text: string) {
      untold = joined(untold, { texts: [text], cards: [] })
      back.abort()
      back = new AbortController()
    },
    ownerSpoke(o: { heardNone: boolean }) {
      untold = untold && tellsMore(untold) ? { ...untold, progress: undefined } : undefined
      if (o.heardNone && telling && tellsMore(telling)) {
        untold = joined({ ...telling, progress: undefined, unheard: true }, untold)
        back.abort()
        back = new AbortController()
      }
      telling = undefined
    },
  }
}
