import { log, logRef } from '../runtime/log.ts'
import { notesToHear, type WahaRow } from '../core/whatsapp.ts'

export type Hearing = { ready: () => boolean; hear: (ogg: Buffer) => Promise<string> }
type Ask = { url: string; key: string; chat: string; rows: WahaRow[]; hearing: Hearing; clock?: () => number }

const FETCH_MS = 15_000
const ALL_MS = 20_000
const MAX_BYTES = 10_000_000
const NOTE_FILES = '/api/files/'

async function soundOf({ url, key, chat }: Ask, id: string): Promise<Buffer> {
  const get = async (path: string) => {
    const r = await fetch(url + path, { headers: { 'X-Api-Key': key }, signal: AbortSignal.timeout(FETCH_MS) })
    if (!r.ok) throw new Error(`the bridge answered ${r.status}`)
    return r
  }
  const message = await (await get(`/api/default/chats/${encodeURIComponent(chat)}/messages/${encodeURIComponent(id)}?downloadMedia=true`)).json() as { media?: { url?: unknown } } | null
  const named = message?.media?.url, path = typeof named === 'string' && URL.canParse(named) ? new URL(named).pathname : ''
  if (!path.startsWith(NOTE_FILES)) throw new Error('the bridge gave no sound')
  const sound = Buffer.from(await (await get(path)).arrayBuffer())
  if (sound.length > MAX_BYTES) throw new Error('the sound is too big')
  return sound
}

export async function wordsOfNotes(ask: Ask): Promise<Map<string, string>> {
  const { chat, rows, hearing, clock = Date.now } = ask, words = new Map<string, string>(), ids = notesToHear(rows), started = clock()
  if (!ids.length || !hearing.ready()) return words
  for (const id of ids) {
    if (clock() - started >= ALL_MS) break
    try {
      const text = await hearing.hear(await soundOf(ask, id))
      if (text) words.set(id, text)
    } catch (e) { log('whatsapp voice note not heard in', logRef(chat), e instanceof Error ? e.name : 'unknown') }
  }
  log(`whatsapp heard ${words.size} of ${ids.length} voice notes in`, logRef(chat))
  return words
}
