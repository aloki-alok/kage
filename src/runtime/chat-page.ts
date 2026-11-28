import { statSync } from 'node:fs'
import type { AppCard, ChatEntry } from '../core/app-contract.ts'
import { chatEntries, maskSecrets } from '../core/chat.ts'
import { approvalPreview } from '../core/preview.ts'
import { appToken, linkToken, readToken } from './owner-key.ts'
import type { OwnerNote } from './owner-notes.ts'
import { newLines } from './transcript-tail.ts'

const TAIL = 1_000_000
const MOST = 32_000_000
const sizeOf = (file: string) => { try { return statSync(file).size } catch { return 0 } }
export type ChatPage = { entries: ChatEntry[]; next: number }

export function chatPage(file: string, after: number | undefined, mask: (s: string) => string): ChatPage {
  const size = sizeOf(file)
  const follows = after !== undefined && after <= size && size - after <= MOST
  const start = follows ? after : Math.max(0, size - TAIL)
  const { lines, offset } = newLines(file, start)
  return { entries: chatEntries(lines, mask), next: offset }
}

const leaves = (v: unknown): string[] => typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(leaves) : []

type Masking = { ownerKey: string; secrets: object }
type Reader = Masking & { project: string; idOf: (key: string) => string | undefined; keys: () => string[] }
const knownTo = (o: Masking, keys: string[]) => [...leaves(o.secrets), o.ownerKey, readToken(o.ownerKey), appToken(o.ownerKey), ...[...new Set(keys)].map(k => linkToken(o.ownerKey, k))]

export function chatReader(o: Reader) {
  return (key: string, after?: number): { session: string } & ChatPage => {
    const session = o.idOf(key)
    if (!session) return { session: '', entries: [], next: 0 }
    const known = knownTo(o, [key, ...o.keys()])
    return { session, ...chatPage(`${o.project}/${session}.jsonl`, after, s => maskSecrets(s, known)) }
  }
}

type OpenCard = Omit<AppCard, 'preview' | 'always'> & { input: Record<string, unknown> }

export function cardList(o: Masking & { open: () => OpenCard[] }) {
  return (): AppCard[] => {
    const open = o.open(), known = knownTo(o, open.map(c => c.key))
    return open.map(({ input, ...c }) => ({ ...c, preview: maskSecrets(approvalPreview(c.tool, input), known), always: c.tool === 'Bash' && c.key.includes('#side-kagelet-') }))
  }
}

export function noteList(o: Masking & { list: () => OwnerNote[]; keys: () => string[] }) {
  return (): OwnerNote[] => {
    const known = knownTo(o, o.keys())
    return o.list().map(n => ({ at: n.at, text: maskSecrets(n.text, known) }))
  }
}

export const masker = (o: Masking, keys: string[]) => {
  const known = knownTo(o, keys)
  return (s: string) => maskSecrets(s, known)
}
