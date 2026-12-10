import { mailOf, plainText, refreshForm, refreshVerdict, type RawEvent, type RawMessage } from '../core/google.ts'
import { readSettings } from './config-files.ts'
import { oauthApp, TOKEN_URLS } from './oauth-apps.ts'

const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages'
const CALENDAR = 'https://www.googleapis.com/calendar/v3/calendars/primary/events'
const TIMEOUT_MS = 15_000
const LIST_MOST = 25
const clamp = (n: number, most: number) => Math.min(Math.max(Math.floor(n) || 1, 1), most)

type Options = { envFile: string; fetch?: typeof fetch; now?: () => number; trouble?: (reason: string | undefined) => void }

export function googleApi(o: Options) {
  const call = o.fetch ?? fetch, now = o.now ?? Date.now
  let cached: { access: string; until: number } | undefined

  async function token(): Promise<string> {
    if (cached && cached.until > now()) return cached.access
    const refresh = readSettings(o.envFile).secrets.google?.refresh
    if (!refresh) throw new Error('Google is not connected. The owner connects it from the Kage app.')
    const app = oauthApp(o.envFile, 'google')
    if (!app) throw new Error('Kage has no Google sign-in app on this Mac, so it cannot read Google.')
    const res = await call(TOKEN_URLS.google, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: refreshForm(app, refresh), signal: AbortSignal.timeout(TIMEOUT_MS) })
    const verdict = refreshVerdict(res.status, await res.json().catch(() => ({})) as Record<string, unknown>, now())
    if ('revoked' in verdict) { cached = undefined; o.trouble?.(verdict.revoked); throw new Error(verdict.revoked) }
    if ('failed' in verdict) throw new Error(verdict.failed)
    cached = verdict
    o.trouble?.(undefined)
    return verdict.access
  }

  async function get<T>(url: string): Promise<T> {
    const res = await call(url, { headers: { authorization: `Bearer ${await token()}`, accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!res.ok) throw new Error(`Google answered ${res.status}.`)
    return await res.json() as T
  }

  const ids = async (q: string, n: number) => ((await get<{ messages?: { id: string }[] }>(`${GMAIL}?${new URLSearchParams({ q, maxResults: String(n) })}`)).messages ?? []).map(m => m.id)
  const message = (id: string, format: 'metadata' | 'full') => get<RawMessage>(`${GMAIL}/${encodeURIComponent(id)}?${new URLSearchParams([['format', format], ...format === 'metadata' ? ['From', 'Subject', 'Date'].map(h => ['metadataHeaders', h]) : []])}`)

  return {
    token,
    async search(q: string, n: number) { return (await Promise.all((await ids(q, clamp(n, LIST_MOST))).map(id => message(id, 'metadata')))).map(mailOf) },
    async read(id: string, max: number) {
      const m = await message(id, 'full')
      const { text, cut } = plainText(m.payload, max)
      return { mail: mailOf(m), body: text, cut }
    },
    async upcoming(n: number): Promise<RawEvent[]> {
      const q = new URLSearchParams({ timeMin: new Date(now()).toISOString(), maxResults: String(clamp(n, LIST_MOST)), singleEvents: 'true', orderBy: 'startTime' })
      return (await get<{ items?: RawEvent[] }>(`${CALENDAR}?${q}`)).items ?? []
    },
    async unread(afterSeconds: number): Promise<RawMessage[]> {
      const full = await Promise.all((await ids(`in:inbox is:unread after:${afterSeconds}`, LIST_MOST)).map(id => message(id, 'full')))
      return full.sort((a, b) => Number(a.internalDate) - Number(b.internalDate))
    },
  }
}

export type GoogleApi = ReturnType<typeof googleApi>
