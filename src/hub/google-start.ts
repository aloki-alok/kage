import type { Config } from '../core/config.ts'
import { ownerLines } from '../core/messages.ts'
import type { Profile } from '../core/owner-profile.ts'
import { claudeOnce, emptyRoom } from '../runtime/claude-once.ts'
import { log } from '../runtime/log.ts'
import { googleApi } from '../runtime/google-api.ts'
import type { Saved } from '../runtime/store.ts'
import { gmailWatch, WATCH_SYSTEM } from './gmail-watch.ts'

const TROUBLE = 'google-trouble'
const TOLD = 'google-trouble-told'
const WATCH_TROUBLE = 'gmail-watch-trouble'
const EVERY_MS = 10 * 60_000
const MODEL_TIMEOUT_MS = 60_000

export function startGoogle(o: { envFile: string; dir: string; config: Config; connected: boolean; saved: Saved; profile: { get: () => Profile }; say: (text: string) => Promise<boolean> }) {
  const reasonAt = (key: string) => { const v = o.saved.load(key); return typeof v === 'string' && v ? v : undefined }
  const setAt = (key: string) => (next: string | undefined) => { if (next !== reasonAt(key)) o.saved.save(key, next ?? null) }
  const setReason = setAt(TROUBLE), setWatchReason = setAt(WATCH_TROUBLE)
  const tell = async (why: string) => {
    const landed = await o.say(ownerLines.googleSignedOut(why)).catch((e: Error) => { log('google notice not sent:', e.message); return false })
    if (!landed) o.saved.save(TOLD, null)
  }
  const signedOut = (why: string | undefined) => {
    const told = o.saved.load(TOLD) === true
    setReason(why)
    if (told !== !!why) o.saved.save(TOLD, why ? true : null)
    if (why && !told) void tell(why)
  }
  const api = googleApi({ envFile: o.envFile, trouble: signedOut })
  const watch = gmailWatch({
    api, saved: o.saved, profile: o.profile, say: o.say, trouble: setWatchReason, on: () => o.connected && o.config.connectors?.google?.watch === true,
    ask: prompt => claudeOnce({ model: 'haiku', system: WATCH_SYSTEM, prompt, cwd: emptyRoom(o.dir), tools: '', timeoutMs: MODEL_TIMEOUT_MS }),
  })
  return {
    api: o.connected ? api : undefined,
    trouble: () => { const why = reasonAt(TROUBLE) ?? reasonAt(WATCH_TROUBLE); return why ? { google: why } : {} },
    clearTrouble: () => signedOut(undefined),
    job: { name: 'gmail watch', every: EVERY_MS, run: (now: number) => watch.tick(now) },
  }
}
