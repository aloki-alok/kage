export type VoiceBook = { on: boolean; owner?: number[]; others: { name: string; voice: number[] }[] }
export type Whose = { mine: boolean; score: number; name?: string }
export type VoicesView = { on: boolean; taught: boolean; others: string[] }

const RATE = 16_000
const SHORTEST_LINE = 0.2
const lineFor = (seconds: number) => seconds < 1 ? SHORTEST_LINE : seconds < 1.5 ? 0.25 : seconds < 3 ? 0.35 : 0.4
const SAME_PERSON = 0.6
const FRAME = 960
const SPEECH = 0.008
const LEAST_SPEECH = 6 * RATE
const PARTS = 3
const NOTHING: VoiceBook = { on: false, others: [] }

export const TEACH_LINES = ['Good morning, let us go through what is waiting for me today.', 'I would like a short summary of every open task and who is on it.', 'Please keep an eye on the server and tell me if anything looks strange.'] as const
export const OTHER_NAME = /^[^\p{Cc}<>[\]]{1,40}$/u

const unit = (v: readonly number[]) => { const size = Math.hypot(...v); return v.map(x => x / size) }
const alike = (a: readonly number[], b: readonly number[]) => a.reduce((sum, x, i) => sum + x * (b[i] ?? 0), 0)

export function whoseVoice(book: VoiceBook, voice: readonly number[], seconds: number): Whose | undefined {
  if (!book.on || !book.owner) return
  const score = alike(voice, book.owner), closest = book.others.map(o => ({ name: o.name, score: alike(voice, o.voice) })).sort((a, b) => b.score - a.score)[0]
  if (!Number.isFinite(score)) return
  if (closest && closest.score > score && closest.score >= SHORTEST_LINE) return { mine: false, score, name: closest.name }
  return { mine: score >= lineFor(seconds), score }
}

export function spokenPart(clip: Buffer, part: string | null): Buffer {
  const [from = 0, to = 0] = /^\d{1,7}-\d{1,7}$/.test(part ?? '') ? part!.split('-').map(at => Number(at) * 2) : []
  return from < to && to <= clip.length ? clip.subarray(from, to) : clip
}

export function speechThirds(pcm: Int16Array): Int16Array[] | undefined {
  const frames: Int16Array[] = []
  for (let at = 0; at + FRAME <= pcm.length; at += FRAME) {
    const frame = pcm.subarray(at, at + FRAME)
    if (Math.sqrt(frame.reduce((sum, v) => sum + (v / 32_768) ** 2, 0) / FRAME) >= SPEECH) frames.push(frame)
  }
  if (frames.length * FRAME < LEAST_SPEECH) return
  const each = Math.floor(frames.length / PARTS)
  return Array.from({ length: PARTS }, (_, i) => Int16Array.from(frames.slice(i * each, (i + 1) * each).flatMap(f => [...f])))
}

export function averageVoice(voices: readonly number[][]): number[] | undefined {
  const [first = []] = voices, middle = unit(first.map((_, i) => voices.reduce((sum, v) => sum + (v[i] ?? 0), 0)))
  return voices.every(v => alike(v, middle) >= SAME_PERSON) ? middle : undefined
}

const isVoice = (v: unknown): v is number[] => Array.isArray(v) && v.length > 0 && v.every(x => typeof x === 'number' && Number.isFinite(x))
const isOther = (o: unknown): o is VoiceBook['others'][number] => typeof o === 'object' && o !== null && 'name' in o && typeof o.name === 'string' && 'voice' in o && isVoice(o.voice)

export function readVoiceBook(text: string): VoiceBook {
  let saved: unknown
  try { saved = JSON.parse(text) } catch { return NOTHING }
  if (typeof saved !== 'object' || saved === null || !('owner' in saved) || !isVoice(saved.owner)) return NOTHING
  return { on: 'on' in saved && saved.on === true, owner: saved.owner, others: 'others' in saved && Array.isArray(saved.others) ? saved.others.filter(isOther) : [] }
}
