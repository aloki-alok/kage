import { log } from './log.ts'
import { noticeKind, type NoticeKind } from '../core/messages.ts'
import type { Saved } from './store.ts'

const NAME = 'owner-notes'
const KEEP_MS = 7 * 24 * 3_600_000
const MOST = 200

export type OwnerNote = { at: number; text: string; kind: NoticeKind }

export function ownerNotes(store: Saved) {
  const fresh = (now: number) => ((store.load(NAME) ?? []) as (Omit<OwnerNote, 'kind'> & { kind?: NoticeKind })[]).filter(n => now - n.at < KEEP_MS).map(n => ({ ...n, kind: n.kind ?? 'notice' }))
  return {
    add(text: string, now: number): boolean {
      try { store.save(NAME, [...fresh(now), { at: now, text, kind: noticeKind(text) }].slice(-MOST)); return true } catch (e) { log('owner note not kept', (e as Error).message); return false }
    },
    list: fresh,
  }
}
