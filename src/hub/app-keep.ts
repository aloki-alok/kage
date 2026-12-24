import { log } from '../runtime/log.ts'

const WAIT_MS = 5 * 60_000
const MOST_NOTES = 200

type Note = { at: number; text: string }
type Keep = {
  channel: () => string | undefined
  present: () => boolean
  away: () => boolean
  now: () => number
  save: (text: string) => boolean
  open: (id: string) => boolean
  post: (text: string) => Promise<boolean>
  pending: { load: () => Note[]; save: (list: Note[]) => void }
}
type Card = { at: number; post: () => Promise<void> }

export function appKept(o: Keep) {
  const cards = new Map<string, Card>()
  const holds = () => o.channel() === 'app' && o.present() && !o.away()
  return {
    holds,
    card(id: string, post: () => Promise<void>) { cards.set(id, { at: o.now(), post }) },
    restore(open: { id: string; post: () => Promise<void> }[]) { for (const c of open) cards.set(c.id, { at: o.now(), post: c.post }) },
    note(text: string): boolean {
      if (!o.save(text)) return false
      o.pending.save([...o.pending.load(), { at: o.now(), text }].slice(-MOST_NOTES))
      return true
    },
    shown() { o.pending.save([]) },
    async sweep() {
      const here = holds()
      const due = (at: number) => !here || o.now() - at >= WAIT_MS
      for (const [id, c] of [...cards]) {
        if (!o.open(id)) { cards.delete(id); continue }
        if (!due(c.at)) continue
        cards.delete(id)
        await c.post().catch(e => { cards.set(id, c); log('card to Slack failed', id, e?.message ?? e) })
      }
      const notes = o.pending.load()
      const late = notes.filter(n => due(n.at))
      if (!late.length) return
      o.pending.save(notes.filter(n => !late.includes(n)))
      const failed: Note[] = []
      for (const n of late) if (!await o.post(n.text).catch(e => { log('note to Slack failed', e?.message ?? e); return false })) failed.push(n)
      if (failed.length) o.pending.save([...failed, ...o.pending.load()].slice(-MOST_NOTES))
    },
  }
}
