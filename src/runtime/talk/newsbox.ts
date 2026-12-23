import type { Desk, News } from './desk.ts'

const joined = (older: News | undefined, newer: News | undefined) =>
  older && newer ? { texts: [...older.texts, ...newer.texts], cards: [...older.cards, ...newer.cards] } : older ?? newer

export function newsBox(ask: Desk['news']) {
  let untold: News | undefined, telling: News | undefined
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
    ownerSpoke(o: { heardNone: boolean }) {
      if (o.heardNone && telling) {
        untold = joined(telling, untold)
        back.abort()
        back = new AbortController()
      }
      telling = undefined
    },
  }
}
