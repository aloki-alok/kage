import { log, logRef } from '../runtime/log.ts'
import { notesToHear, type WahaRow } from '../core/whatsapp.ts'

export type Hearing = { ready: () => boolean; hear: (ogg: Buffer, stop: AbortSignal) => Promise<string> }
type Ask = { url: string; key: string; chat: string; rows: WahaRow[]; hearing: Hearing; allMs?: number }

const ALL_MS = 20_000
const MAX_BYTES = 10_000_000
const NOTE_FILES = '/api/files/'

async function soundOf({ url, key, chat }: Ask, id: string, stop: AbortSignal): Promise<Buffer> {
  const get = async (path: string) => {
    const r = await fetch(url + path, { headers: { 'X-Api-Key': key }, signal: stop })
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

async function hearAll(ask: Ask, ids: string[], words: Map<string, string>, stop: AbortSignal) {
  for (const id of ids) {
    if (stop.aborted) return
    try {
      const text = await ask.hearing.hear(await soundOf(ask, id, stop), stop)
      if (text && !stop.aborted) words.set(id, text)
    } catch (e) { log('whatsapp voice note not heard in', logRef(ask.chat), e instanceof Error ? e.name : 'unknown') }
  }
}

export async function wordsOfNotes(ask: Ask): Promise<Map<string, string>> {
  const words = new Map<string, string>(), ids = notesToHear(ask.rows), limit = new AbortController()
  if (!ids.length) return words
  const timeUp = new Promise<void>(done => { limit.signal.addEventListener('abort', () => done()) }), timer = setTimeout(() => limit.abort(), ask.allMs ?? ALL_MS)
  try {
    if (!ask.hearing.ready()) return words
    await Promise.race([hearAll(ask, ids, words, limit.signal), timeUp])
    log(`whatsapp heard ${words.size} of ${ids.length} voice notes in`, logRef(ask.chat))
  } catch (e) { log('whatsapp voice notes could not be heard in', logRef(ask.chat), e instanceof Error ? e.name : 'unknown') } finally { clearTimeout(timer) }
  return words
}
