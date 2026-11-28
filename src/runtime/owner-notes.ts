import { log } from './log.ts'
import type { Saved } from './store.ts'

const NAME = 'owner-notes'
const KEEP_MS = 7 * 24 * 3_600_000
const MOST = 200

export type OwnerNote = { at: number; text: string }

export function ownerNotes(store: Saved) {
  const fresh = (now: number) => ((store.load(NAME) ?? []) as OwnerNote[]).filter(n => now - n.at < KEEP_MS)
  return {
    add(text: string, now: number) {
      try { store.save(NAME, [...fresh(now), { at: now, text }].slice(-MOST)) } catch (e) { log('owner note not kept', (e as Error).message) }
    },
    list: fresh,
  }
}
