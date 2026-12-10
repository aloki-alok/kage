import type { Config } from '../core/config.ts'
import type { Profile } from '../core/owner-profile.ts'
import { claudeGmail } from '../runtime/claude-gmail.ts'
import { claudeOnce, emptyRoom } from '../runtime/claude-once.ts'
import { googleApi } from '../runtime/google-api.ts'
import type { Saved } from '../runtime/store.ts'
import type { claudeConnectors } from './claude-connectors.ts'
import { gmailWatch, WATCH_SYSTEM } from './gmail-watch.ts'

const TROUBLE = 'google-trouble'
const WATCH_TROUBLE = 'gmail-watch-trouble'
const EVERY_MS = 10 * 60_000
const MODEL_TIMEOUT_MS = 60_000
const SESSION_TIMEOUT_MS = 180_000

export function startGoogle(o: { envFile: string; dir: string; config: Config; connected: boolean; saved: Saved; profile: { get: () => Profile }; say: (text: string) => Promise<boolean>; claude: Pick<ReturnType<typeof claudeConnectors>, 'facts' | 'tools'> }) {
  const reasonAt = (key: string) => { const v = o.saved.load(key); return typeof v === 'string' && v ? v : undefined }
  const setAt = (key: string) => (next: string | undefined) => { if (next !== reasonAt(key)) o.saved.save(key, next ?? null) }
  const setReason = setAt(TROUBLE), setWatchReason = setAt(WATCH_TROUBLE)
  const api = googleApi({ envFile: o.envFile, trouble: setReason })
  const watch = gmailWatch({
    ...o.connected && { api }, claude: { present: () => o.claude.facts().gmail, unread: claudeGmail({ tools: o.claude.tools, ask: (system, prompt, connectors) => claudeOnce({ model: 'haiku', system, prompt, cwd: emptyRoom(o.dir), tools: '', connectors, timeoutMs: SESSION_TIMEOUT_MS }) }).unread },
    saved: o.saved, profile: o.profile, say: o.say, trouble: setWatchReason, on: () => o.config.connectors?.google?.watch === true,
    ask: prompt => claudeOnce({ model: 'haiku', system: WATCH_SYSTEM, prompt, cwd: emptyRoom(o.dir), tools: '', timeoutMs: MODEL_TIMEOUT_MS }),
  })
  return {
    api: o.connected ? api : undefined,
    trouble: () => { const why = reasonAt(TROUBLE) ?? reasonAt(WATCH_TROUBLE); return why ? { google: why } : {} },
    clearTrouble: () => setReason(undefined),
    job: { name: 'gmail watch', every: EVERY_MS, run: (now: number) => watch.tick(now) },
  }
}
