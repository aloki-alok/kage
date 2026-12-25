import { open } from 'node:fs/promises'
import type { MessageFound, MessageHit } from '../core/app-contract.ts'
import { chatEntries } from '../core/chat.ts'
import { saysAll, searchWords, snippetOf } from '../core/message-search.ts'
import { masker, predecessorOf } from './chat-page.ts'

const MOST_BYTES = 32_000_000, PER_CHAT = 5, MOST_HITS = 30, SESSIONS_BACK = 20, BUDGET_MS = 3_000

type Options = { project: string; keys: () => string[]; idOf: (key: string) => string | undefined; ownerKey: string; secrets: object; budgetMs?: number; now?: () => number }
type Search = { words: string[]; escaped: string[]; mask: (s: string) => string; late: () => boolean }
type Read = { hits: MessageHit[]; more: boolean; partial: boolean }

async function textOf(file: string): Promise<{ text: string; cut: boolean } | undefined> {
  const handle = await open(file, 'r').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return undefined; throw e })
  if (!handle) return undefined
  try {
    const { size } = await handle.stat(), length = Math.min(size, MOST_BYTES), buffer = Buffer.alloc(length)
    const { bytesRead } = await handle.read(buffer, 0, length, size - length)
    return { text: buffer.toString('utf8', 0, bytesRead), cut: size > length }
  } finally { await handle.close() }
}

const REFUSED = /"tool_use_id":"([\w-]+)"/g
const refusedIn = (lines: readonly string[]) => new Set(lines.filter(l => l.includes('"is_error":true')).flatMap(l => [...l.matchAll(REFUSED)].map(m => m[1]!)))

function hitsIn(text: string, key: string, session: string, s: Search, room: number): { hits: MessageHit[]; more: boolean } {
  const lower = text.toLowerCase()
  if (!s.escaped.every(w => lower.includes(w))) return { hits: [], more: false }
  const lines = text.split('\n'), refused = refusedIn(lines), hits: MessageHit[] = []
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i]!.toLowerCase().includes(s.escaped[0]!)) continue
    for (const e of chatEntries([lines[i]!], s.mask).reverse()) {
      if (e.kind !== 'asked' && e.kind !== 'reply' && e.kind !== 'note') continue
      if (e.kind === 'reply' && refused.has(e.id ?? '') || !saysAll(e.text, s.words)) continue
      if (hits.length === room) return { hits, more: true }
      hits.push({ key, session, at: e.at, from: e.kind === 'asked' ? 'you' : 'kage', text: snippetOf(e.text, s.words) })
    }
  }
  return { hits, more: false }
}

async function inChat(o: Options, key: string, s: Search): Promise<Read> {
  const found: Read = { hits: [], more: false, partial: false }
  let session = o.idOf(key)
  for (let back = 0; session && back < SESSIONS_BACK && !found.more; back++) {
    if (s.late()) return { ...found, partial: true }
    const file = `${o.project}/${session}.jsonl`, read = await textOf(file)
    if (!read) break
    const here = hitsIn(read.text, key, session, s, PER_CHAT - found.hits.length)
    found.hits.push(...here.hits)
    found.more = here.more
    found.partial ||= read.cut
    session = predecessorOf(file, session)
  }
  return found
}

export function messageSearch(o: Options) {
  return async (query: string): Promise<MessageFound> => {
    const words = searchWords(query)
    if (!words.length) return { hits: [], more: false }
    const now = o.now ?? Date.now, until = now() + (o.budgetMs ?? BUDGET_MS), keys = o.keys()
    const s: Search = { words, escaped: words.map(w => JSON.stringify(w).slice(1, -1)), mask: masker(o, keys), late: () => now() > until }
    const hits: MessageHit[] = []
    let more = false, partial = false
    for (const key of keys) {
      if (s.late()) { partial = true; break }
      const found = await inChat(o, key, s)
      hits.push(...found.hits)
      more ||= found.more
      partial ||= found.partial
    }
    hits.sort((a, b) => b.at - a.at)
    return { hits: hits.slice(0, MOST_HITS), more: more || hits.length > MOST_HITS, ...partial && { partial: true as const } }
  }
}
