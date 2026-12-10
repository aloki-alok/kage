import { log } from '../runtime/log.ts'

const CARD_WAIT_MS = 5 * 60_000

type Keep = {
  channel: () => string | undefined
  present: () => boolean
  away: () => boolean
  now: () => number
  save: (text: string) => boolean
  open: (id: string) => boolean
  post: (text: string) => Promise<boolean>
}

export function appKept(o: Keep) {
  const cards = new Map<string, { at: number; post: () => Promise<void> }>()
  let notes: string[] = []
  const holds = () => o.channel() === 'app' && o.present() && !o.away()
  return {
    holds,
    card(id: string, post: () => Promise<void>) { cards.set(id, { at: o.now(), post }) },
    note(text: string): boolean {
      if (!o.save(text)) return false
      notes.push(text)
      return true
    },
    shown() { notes = [] },
    async sweep() {
      const here = holds()
      for (const [id, c] of [...cards]) {
        if (!o.open(id)) { cards.delete(id); continue }
        if (here && o.now() - c.at < CARD_WAIT_MS) continue
        cards.delete(id)
        await c.post().catch(e => log('card to Slack failed', id, e?.message ?? e))
      }
      if (here) return
      const unseen = notes
      notes = []
      for (const text of unseen) await o.post(text)
    },
  }
}
