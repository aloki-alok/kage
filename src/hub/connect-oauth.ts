import { randomBytes } from 'node:crypto'
import { connectorStates, type ConnectorName } from '../core/connect.ts'
import { authorizeUrl, callbackVerdict, ENDPOINTS, grantFrom, OAUTH_PROVIDERS, type Endpoints, isRedirect, pkceChallenge, unsupportedReason, type OAuthProvider } from '../core/oauth.ts'
import { turnOff } from '../runtime/connector-switch.ts'
import { oauthApp, providerOf, TOKEN_URLS } from '../runtime/oauth-apps.ts'
import { readSettings, updateConfig, updateSecrets } from '../runtime/config-files.ts'

const TEN_MINUTES = 600_000
const GITHUB_USER = 'https://api.github.com/user'
const NAMES: readonly string[] = ['github', 'browser', 'email', 'voice', 'siri', 'whatsapp', 'meeting', 'sms', 'slack', 'google']
const PROVIDER_NAMES: Record<OAuthProvider, string> = { slack: 'Slack', github: 'GitHub', google: 'Google' }
const IGNORED = { refused: 'This sign-in did not start in Kage, so Kage ignored it.' }

type Flow = { envFile: string; now?: () => number; ttlMs?: number; fetch?: typeof fetch; endpoints?: Record<OAuthProvider, Endpoints & { token: string }>; userApi?: string }
type Pending = { provider: OAuthProvider; state: string; verifier: string; redirect: string; until: number }
type Started = { url: string } | { unsupported: string } | { refused: string }
type Finished = { connector: OAuthProvider; state: 'on' | 'unset' } | { refused: string }

export function connectFlow(o: Flow) {
  const now = o.now ?? Date.now, ttl = o.ttlMs ?? TEN_MINUTES, call = o.fetch ?? fetch
  const endpoints = o.endpoints ?? Object.fromEntries(OAUTH_PROVIDERS.map(p => [p, { ...ENDPOINTS[p], token: TOKEN_URLS[p] }])) as Record<OAuthProvider, Endpoints & { token: string }>
  const pending = new Map<string, Pending>()

  function start(connector: unknown, redirect: unknown): Started {
    if (typeof connector !== 'string' || !NAMES.includes(connector)) return { refused: `Kage cannot connect ${String(connector)}.` }
    const provider = providerOf(connector)
    if (!provider) return { unsupported: unsupportedReason(connector) ?? `${connector} has no sign-in.` }
    if (typeof redirect !== 'string' || !isRedirect(redirect)) return { refused: 'The sign-in must come back to the Kage app on this Mac.' }
    if (connectorStates(readSettings(o.envFile))[provider].state === 'on') return { refused: `${PROVIDER_NAMES[provider]} is already connected. Disconnect it first.` }
    const app = oauthApp(o.envFile, provider)
    if (!app) return { refused: `Kage has no ${PROVIDER_NAMES[provider]} sign-in app on this Mac yet. Add your own app in oauth-apps.json, or wait for the Kage app.` }
    for (const [k, p] of pending) if (p.until <= now() || p.provider === provider) pending.delete(k)
    const state = randomBytes(24).toString('hex'), verifier = randomBytes(32).toString('base64url')
    pending.set(state, { provider, state, verifier, redirect, until: now() + ttl })
    return { url: authorizeUrl({ provider, clientId: app.clientId, redirect, state, challenge: pkceChallenge(verifier), endpoints: endpoints[provider] }) }
  }

  async function tokenFor(p: Pending, code: string) {
    const app = oauthApp(o.envFile, p.provider)!
    const form = new URLSearchParams({ code, client_id: app.clientId, redirect_uri: p.redirect, grant_type: 'authorization_code' })
    if (app.clientSecret) form.set('client_secret', app.clientSecret)
    if (endpoints[p.provider].pkce) form.set('code_verifier', p.verifier)
    const res = await call(endpoints[p.provider].token, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: form, signal: AbortSignal.timeout(15_000) })
    return (await res.json()) as Record<string, unknown>
  }

  async function githubAccount(token: string) {
    const res = await call(o.userApi ?? GITHUB_USER, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, signal: AbortSignal.timeout(15_000) })
    const who = (await res.json()) as { login?: unknown; id?: unknown }
    return typeof who.login === 'string' && /^[\w-]+$/.test(who.login) && Number.isInteger(who.id) ? { login: who.login, userId: who.id as number } : undefined
  }

  async function finish(got: { state?: string; code?: string; error?: string }): Promise<Finished> {
    const p = got.state ? pending.get(got.state) : undefined
    if (!p || p.until <= now()) return IGNORED
    pending.delete(p.state)
    const verdict = callbackVerdict(p, got)
    if ('refused' in verdict) return verdict
    try {
      const grant = grantFrom(p.provider, await tokenFor(p, verdict.code))
      if ('refused' in grant) return grant
      const account = grant.secrets.githubToken ? await githubAccount(grant.secrets.githubToken) : undefined
      if (grant.secrets.githubToken && !account) return { refused: 'GitHub gave a token but no account, so nothing was connected.' }
      updateSecrets(o.envFile, s => ({ ...s, ...grant.secrets, ...grant.secrets.slack && { slack: { ...s.slack, ...grant.secrets.slack } } }))
      if (account) updateConfig(o.envFile, c => ({ ...c, connectors: { ...c.connectors, github: { ...c.connectors?.github, ...account } } }))
      return { connector: p.provider, state: connectorStates(readSettings(o.envFile))[p.provider].state === 'on' ? 'on' : 'unset' }
    } catch (e) {
      return { refused: `${PROVIDER_NAMES[p.provider]} could not be reached (${(e as Error).name}). Try again.` }
    }
  }

  const off = (connector: string) => NAMES.includes(connector) ? turnOff(o.envFile, connector as ConnectorName) : { refused: `Kage cannot disconnect ${connector}.` }
  return { start, finish, off }
}
