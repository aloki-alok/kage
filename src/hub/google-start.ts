import type { Config } from '../core/config.ts'
import type { Profile } from '../core/owner-profile.ts'
import { claudeOnce, emptyRoom } from '../runtime/claude-once.ts'
import { googleApi } from '../runtime/google-api.ts'
import type { Saved } from '../runtime/store.ts'
import { gmailWatch, WATCH_SYSTEM } from './gmail-watch.ts'

const TROUBLE = 'google-trouble'
const EVERY_MS = 10 * 60_000
const MODEL_TIMEOUT_MS = 60_000

export function startGoogle(o: { envFile: string; dir: string; config: Config; connected: boolean; saved: Saved; profile: { get: () => Profile }; say: (text: string) => Promise<boolean> }) {
  const reason = () => (typeof o.saved.load(TROUBLE) === 'string' ? o.saved.load(TROUBLE) as string : undefined)
  const setReason = (next: string | undefined) => { if (next !== reason()) o.saved.save(TROUBLE, next ?? null) }
  const api = googleApi({ envFile: o.envFile, trouble: setReason })
  const watch = gmailWatch({
    api, saved: o.saved, profile: o.profile, say: o.say, on: () => o.connected && o.config.connectors?.google?.watch === true,
    ask: prompt => claudeOnce({ model: 'haiku', system: WATCH_SYSTEM, prompt, cwd: emptyRoom(o.dir), tools: '', timeoutMs: MODEL_TIMEOUT_MS }),
  })
  return {
    api: o.connected ? api : undefined,
    trouble: () => (reason() ? { google: reason()! } : {}),
    clearTrouble: () => setReason(undefined),
    job: { name: 'gmail watch', every: EVERY_MS, run: (now: number) => watch.tick(now) },
  }
}
