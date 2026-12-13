import { statSync } from 'node:fs'
import type { AppCard, ChatCursor, ChatEntry } from '../core/app-contract.ts'
import { chatEntries, maskSecrets } from '../core/chat.ts'
import { approvalPreview, cardTitle } from '../core/preview.ts'
import { heldCommand } from '../core/held.ts'
import { appToken, linkToken, readToken } from './owner-key.ts'
import type { OwnerNote } from './owner-notes.ts'
import { linesBefore, newLines } from './transcript-tail.ts'

const TAIL = 1_000_000
const MOST = 32_000_000
const sizeOf = (file: string) => { try { return statSync(file).size } catch { return 0 } }
export type ChatPage = { entries: ChatEntry[]; next: number; from: number }
const SPAN = { span: TAIL, most: MOST }

export function chatPage(file: string, after: number | undefined, mask: (s: string) => string): ChatPage {
  const size = sizeOf(file)
  if (after !== undefined && after <= size && size - after <= MOST) {
    const { lines, offset } = newLines(file, after)
    return { entries: chatEntries(lines, mask), next: offset, from: after }
  }
  const w = linesBefore(file, size, SPAN)
  return { entries: chatEntries(w.lines, mask), next: w.to, from: w.from }
}

export function earlierPage(file: string, before: number, mask: (s: string) => string): ChatPage {
  const w = linesBefore(file, Math.min(before, sizeOf(file)), SPAN)
  return { entries: chatEntries(w.lines, mask), next: w.to, from: w.from }
}

const leaves = (v: unknown): string[] => typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(leaves) : []

type Masking = { ownerKey: string; secrets: object }
type Reader = Masking & { project: string; idOf: (key: string) => string | undefined; keys: () => string[] }
const knownTo = (o: Masking, keys: string[]) => [...leaves(o.secrets), o.ownerKey, readToken(o.ownerKey), appToken(o.ownerKey), ...[...new Set(keys)].map(k => linkToken(o.ownerKey, k))]

export function chatReader(o: Reader) {
  return (key: string, at?: ChatCursor): { session: string } & ChatPage => {
    const session = o.idOf(key)
    if (!session) return { session: '', entries: [], next: 0, from: 0 }
    const known = knownTo(o, [key, ...o.keys()])
    const file = `${o.project}/${session}.jsonl`, mask = (s: string) => maskSecrets(s, known)
    return { session, ...at && 'before' in at ? earlierPage(file, at.before, mask) : chatPage(file, at?.after, mask) }
  }
}

type OpenCard = Omit<AppCard, 'preview' | 'always' | 'title' | 'kind' | 'place'> & { input: Record<string, unknown> }

export function cardList(o: Masking & { open: () => OpenCard[]; placeOf?: (key: string) => string }) {
  return (): AppCard[] => {
    const open = o.open(), known = knownTo(o, open.map(c => c.key)), mask = (s: string) => maskSecrets(s, known)
    return open.map(({ input, ...c }) => {
      const kind = c.tool === 'Bash' ? heldCommand(String(input.command ?? '')) : undefined
      const place = o.placeOf?.(c.key)
      return { ...c, preview: mask(approvalPreview(c.tool, input)), always: c.tool === 'Bash' && c.key.includes('#side-kagelet-'), title: mask(cardTitle(c.tool, input)), ...kind && { kind }, ...place && { place: mask(place) } }
    })
  }
}

export function noteList(o: Masking & { list: () => OwnerNote[]; keys: () => string[] }) {
  return (): OwnerNote[] => {
    const known = knownTo(o, o.keys())
    return o.list().map(n => ({ at: n.at, text: maskSecrets(n.text, known), kind: n.kind }))
  }
}

export const masker = (o: Masking, keys: string[]) => {
  const known = knownTo(o, keys)
  return (s: string) => maskSecrets(s, known)
}
