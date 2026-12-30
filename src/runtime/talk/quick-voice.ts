import { soonest } from '../../core/talk.ts'

type Good = (text: string, locale: string | undefined, spareMs: number, style?: number) => Promise<Buffer | undefined>
type Backup = (text: string, signal: AbortSignal, locale: string | undefined) => Promise<Buffer>
type Options = { good: Good; backup: Backup; headStartMs?: number }

type Spoken = { locale: string | undefined; style: number | undefined }

const HEAD_START_MS = 600
const BYTES_PER_MS = 48
const FASTEST_PACE = 1.5
const shownToCaller = () => undefined

export function quickVoice({ good, backup, headStartMs = HEAD_START_MS }: Options) {
  let reply: AbortSignal | undefined, playsUntil = 0

  async function soundOf(text: string, signal: AbortSignal, { locale, style }: Spoken): Promise<Buffer> {
    const spareMs = Math.max(0, playsUntil - performance.now()), won = new AbortController()
    let ready: Promise<Buffer> | undefined
    const start = () => { ready ??= backup(text, AbortSignal.any([signal, won.signal]), locale); ready.catch(shownToCaller); return ready }
    const timer = setTimeout(start, spareMs + headStartMs)
    try {
      const voice = await good(text, locale, spareMs, style)
      if (!voice) return await start()
      won.abort()
      return voice
    } finally { clearTimeout(timer) }
  }

  return async function* speak(text: string, signal: AbortSignal, locale: string | undefined, style?: number) {
    if (reply !== signal) { reply = signal; playsUntil = 0 }
    for (const part of soonest(text)) {
      if (signal.aborted) return
      const voice = await soundOf(part, signal, { locale, style })
      if (signal.aborted) return
      playsUntil = Math.max(playsUntil, performance.now()) + voice.length / BYTES_PER_MS / FASTEST_PACE
      yield voice
    }
  }
}
