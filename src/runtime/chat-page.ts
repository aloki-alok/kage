import { statSync } from 'node:fs'
import type { ChatEntry } from '../core/app-contract.ts'
import { chatEntries, maskSecrets } from '../core/chat.ts'
import { appToken, linkToken, readToken } from './owner-key.ts'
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

type Reader = { project: string; idOf: (key: string) => string | undefined; keys: () => string[]; ownerKey: string; secrets: object }

export function chatReader(o: Reader) {
  return (key: string, after?: number): ({ session: string } & ChatPage) | { refused: string } => {
    const session = o.idOf(key)
    if (!session) return { refused: 'no chat has that key' }
    const known = [...leaves(o.secrets), o.ownerKey, readToken(o.ownerKey), appToken(o.ownerKey), ...[...new Set([key, ...o.keys()])].map(k => linkToken(o.ownerKey, k))]
    return { session, ...chatPage(`${o.project}/${session}.jsonl`, after, s => maskSecrets(s, known)) }
  }
}
