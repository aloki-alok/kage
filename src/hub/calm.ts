import { noticeOf, reachOf, type Reach } from '../core/messages.ts'
import { roundupMore, roundupNote, type About, type Kept, type Line } from '../core/roundup.ts'
import { editedNote, type Edit } from '../core/morning-note.ts'
import { log } from '../runtime/log.ts'
import type { Saved } from '../runtime/store.ts'

const KEPT = 'roundup-kept', SHOWN = 'roundup-shown'
const MOST_KEPT = 300

export type Note = { text: string; shown: Line[]; of: Kept[] }
export type Calm = ReturnType<typeof calmNotices>

export function calmNotices(o: { saved: Saved; on: () => boolean; now: () => number; logged: (what: string, reach: Reach) => void; hide: (s: string) => string }) {
  const kept = () => (o.saved.load(KEPT) ?? []) as Kept[]
  const idOf = (k: Kept) => JSON.stringify(k)
  function keep(from: string, text: string, about?: About): boolean {
    if (kept().length >= MOST_KEPT) return false
    try { o.saved.save(KEPT, [...kept(), { at: o.now(), from, text, ...about && { about } }]); return true } catch (e) { log('roundup line not kept', (e as Error).message); return false }
  }
  return {
    on: o.on,
    keep,
    quiet(text: string): boolean {
      const reach = reachOf(text)
      if (!o.on() || reach === 'now') return false
      if (reach === 'roundup' && !keep(noticeOf(text), text)) return false
      o.logged(noticeOf(text), reach)
      return true
    },
    note(also: Kept[] = []): Note | undefined {
      const of = [...kept(), ...also], note = roundupNote(of.map(k => ({ ...k, text: o.hide(k.text) })))
      return note && { ...note, of }
    },
    edited(note: Note, edit: Edit): Note {
      return { ...note, ...editedNote(note.of.map(k => ({ ...k, text: o.hide(k.text) })), edit) }
    },
    sent(note: Note) {
      const gone = new Set(note.of.map(idOf))
      o.saved.save(SHOWN, note.shown)
      o.saved.save(KEPT, kept().filter(k => !gone.has(idOf(k))))
    },
    more: (n?: number) => roundupMore((o.saved.load(SHOWN) ?? []) as Line[], n),
  }
}
