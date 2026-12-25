import { createSign } from 'node:crypto'
import { ownerLines } from '../core/messages.ts'
import { log } from '../runtime/log.ts'

const API = 'https://api.github.com'
const PAGES = 10
const READ_MS = 15_000
const WRITE_MS = 60_000
const READS = new Set(['GET', undefined])
const timed = (fetchFn: typeof fetch): typeof fetch => (url, init) => fetchFn(url, { ...init, signal: AbortSignal.timeout(READS.has(init?.method) ? READ_MS : WRITE_MS) })
const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')

export function appJwt(id: number, key: string, now = Date.now()): string {
  const iat = Math.floor(now / 1000) - 60
  const signed = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iat, exp: iat + 600, iss: String(id) })}`
  return `${signed}.${createSign('RSA-SHA256').update(signed).sign(key).toString('base64url')}`
}

export async function appInstallations(app: { id: number; key: string }, fetchFn: typeof fetch = fetch): Promise<{ id: number; account?: { login?: string } }[]> {
  const headers = { Authorization: `Bearer ${appJwt(app.id, app.key)}`, Accept: 'application/vnd.github+json' }
  const all: { id: number; account?: { login?: string } }[] = []
  let url: string | undefined = `${API}/app/installations?per_page=100`
  for (let page = 0; url && page < PAGES; page++) {
    const r: Response = await timed(fetchFn)(url, { headers })
    if (!r.ok) throw new Error(`GitHub refused the app's token listing installations (${r.status})`)
    all.push(...await r.json() as typeof all)
    url = /<([^>]+)>;\s*rel="next"/.exec(r.headers.get('link') ?? '')?.[1]
  }
  return all
}

export type Delivered = { id: string; guid: string; event: string; status_code: number; delivered_at: string }
const DELIVERY_PAGES = 30
const deliveriesIn = (json: string) => JSON.parse(json.replace(/"id":\s*(\d+)/g, '"id":"$1"')) as Delivered[]

export function appDeliveries(app: { id: number; key: string }, fetchFn: typeof fetch = fetch) {
  const get = async (url: string) => {
    const r = await timed(fetchFn)(url, { headers: { Authorization: `Bearer ${appJwt(app.id, app.key)}`, Accept: 'application/vnd.github+json' } })
    if (!r.ok) throw new GithubRefused(r.status, `GitHub refused to show the app's deliveries (${r.status})`)
    return r
  }
  return {
    async since(from: number): Promise<Delivered[]> {
      const found: Delivered[] = []
      let url: string | undefined = `${API}/app/hook/deliveries?per_page=100`
      for (let page = 0; url && page < DELIVERY_PAGES; page++) {
        const r = await get(url), all = deliveriesIn(await r.text()), recent = all.filter(d => Date.parse(d.delivered_at) >= from)
        found.push(...recent)
        if (recent.length < all.length) break
        url = /<([^>]+)>;\s*rel="next"/.exec(r.headers.get('link') ?? '')?.[1]
      }
      if (url && found.length >= DELIVERY_PAGES * 100) log(`github: more than ${found.length} deliveries since the last look, so the oldest are not read`)
      return found
    },
    payload: async (id: string): Promise<unknown> => (await (await get(`${API}/app/hook/deliveries/${id}`)).json() as { request: { payload: unknown } }).request.payload,
  }
}

export class GithubRefused extends Error {
  readonly status: number
  readonly limited: boolean
  constructor(status: number, message: string, limited = false) { super(message); this.status = status; this.limited = limited }
}

const rateLimited = async (r: Response) => r.status === 403 && (r.headers.get('x-ratelimit-remaining') === '0' || r.headers.has('retry-after') || /rate limit/i.test(await r.text()))

const ONCE_MS = 24 * 3_600_000
export function failureTeller(notify: (text: string) => void, now = Date.now): (e: unknown) => void {
  const told = new Map<string, number>()
  return e => {
    const repo = e instanceof GithubRefused && e.status === 403 && !e.limited ? /\/repos\/([\w.-]+\/[\w.-]+)/.exec(e.message)?.[1] : undefined
    if (!repo) return notify(ownerLines.githubFailed(e))
    if (now() - (told.get(repo) ?? -Infinity) < ONCE_MS) return
    told.set(repo, now())
    notify(ownerLines.githubNoAccess(repo))
  }
}

export type GithubCall = (method: 'GET' | 'POST' | 'PUT' | 'PATCH', path: string, body?: Record<string, unknown>) => Promise<unknown>
const TOKEN_MARGIN_MS = 300_000

export function installationCall(app: { id: number; key: string }, fetchFn: typeof fetch = fetch, now = Date.now): (installation: number) => GithubCall {
  const tokens = new Map<number, { token: string; until: number }>()
  const token = async (installation: number) => {
    const held = tokens.get(installation)
    if (held && held.until > now()) return held.token
    const r = await timed(fetchFn)(`${API}/app/installations/${installation}/access_tokens`, { method: 'POST', headers: { Authorization: `Bearer ${appJwt(app.id, app.key)}`, Accept: 'application/vnd.github+json' } })
    if (!r.ok) throw new GithubRefused(r.status, `GitHub refused an installation token for ${installation} (${r.status})`)
    const got = await r.json() as { token: string; expires_at: string }
    tokens.set(installation, { token: got.token, until: Date.parse(got.expires_at) - TOKEN_MARGIN_MS })
    return got.token
  }
  return installation => async (method, path, body) => {
    const headers: Record<string, string> = { Authorization: `Bearer ${await token(installation)}`, Accept: 'application/vnd.github+json' }
    if (body) headers['Content-Type'] = 'application/json'
    const r = await timed(fetchFn)(`${API}${path}`, { method, headers, ...(body && { body: JSON.stringify(body) }) })
    if (!r.ok) throw new GithubRefused(r.status, `GitHub answered ${r.status} to ${method} ${path}`, await rateLimited(r))
    return r.status === 204 ? {} : r.json()
  }
}
