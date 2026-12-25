import { open } from 'node:fs/promises'
import type { MessageFound, MessageHit } from '../core/app-contract.ts'
import { chatEntries } from '../core/chat.ts'
import { saysAll, searchWords, snippetOf } from '../core/message-search.ts'
import { masker, predecessorOf } from './chat-page.ts'
import { log } from './log.ts'

const MOST_BYTES = 32_000_000, PER_CHAT = 5, MOST_HITS = 30, SESSIONS_BACK = 20, BUDGET_MS = 3_000, TURN_CHARS = 500_000

type Options = { project: string; keys: () => string[]; idOf: (key: string) => string | undefined; ownerKey: string; secrets: object; budgetMs?: number; now?: () => number; breathe?: () => Promise<void> }
type Search = { words: string[]; escaped: string[]; mask: (s: string) => string; late: () => boolean; turn: (chars: number) => Promise<void> }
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

const OWNER_BY_SIRI = 'Said to Siri'
const nextTurn = () => new Promise<void>(done => setImmediate(done))

function turns(breathe: () => Promise<void>) {
  let read = 0
  return async (chars: number) => {
    read += chars
    if (read < TURN_CHARS) return
    read = 0
    await breathe()
  }
}

const REFUSED = /"tool_use_id":"([\w-]+)"/g
async function refusedIn(lines: readonly string[], s: Search) {
  const refused = new Set<string>()
  for (const line of lines) {
    if (line.includes('"is_error":true')) for (const m of line.matchAll(REFUSED)) refused.add(m[1]!)
    await s.turn(line.length)
    if (s.late()) break
  }
  return refused
}

type In = { hits: MessageHit[]; more: boolean }

async function hitsIn(text: string, key: string, session: string, s: Search, room: number): Promise<In> {
  const lower = text.toLowerCase()
  if (!s.escaped.every(w => lower.includes(w))) return { hits: [], more: false }
  const lines = text.split('\n'), refused = await refusedIn(lines, s), hits: MessageHit[] = []
  for (let i = lines.length - 1; i >= 0 && !s.late(); i--) {
    await s.turn(lines[i]!.length)
    if (!lines[i]!.toLowerCase().includes(s.escaped[0]!)) continue
    for (const [n, e] of [...chatEntries([lines[i]!], s.mask).entries()].reverse()) {
      if (e.kind !== 'asked' && e.kind !== 'reply' && e.kind !== 'note') continue
      if (e.kind === 'reply' && refused.has(e.id ?? '') || !saysAll(e.text, s.words)) continue
      if (hits.length === room) return { hits, more: true }
      const who = e.kind === 'asked' && e.who !== OWNER_BY_SIRI ? e.who : undefined
      hits.push({ id: `${session}:${i}.${n}`, key, session, at: e.at, from: e.kind === 'asked' ? 'you' : 'kage', ...who && { who }, text: snippetOf(e.text, s.words) })
    }
  }
  return { hits, more: false }
}

async function inChat(o: Options, key: string, s: Search): Promise<Read> {
  const found: Read = { hits: [], more: false, partial: false }
  let session = o.idOf(key), back = 0
  for (; session && back < SESSIONS_BACK && !found.more; back++) {
    if (s.late()) return { ...found, partial: true }
    const file = `${o.project}/${session}.jsonl`
    const read = await textOf(file).catch((e: Error) => { log('search could not read a transcript', e.message); return null })
    if (read === null) return { ...found, partial: true }
    if (!read) break
    await s.turn(read.text.length)
    const here = await hitsIn(read.text, key, session, s, PER_CHAT - found.hits.length)
    found.hits.push(...here.hits)
    found.more = here.more
    found.partial ||= read.cut || s.late()
    session = predecessorOf(file, session)
  }
  found.partial ||= !!session && back === SESSIONS_BACK
  return found
}

export function messageSearch(o: Options) {
  return async (query: string, gone?: AbortSignal): Promise<MessageFound> => {
    const words = searchWords(query)
    if (!words.length) return { hits: [], more: false }
    const now = o.now ?? Date.now, until = now() + (o.budgetMs ?? BUDGET_MS), keys = o.keys()
    const s: Search = { words, escaped: words.map(w => JSON.stringify(w).slice(1, -1)), mask: masker(o, keys), late: () => !!gone?.aborted || now() > until, turn: turns(o.breathe ?? nextTurn) }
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
