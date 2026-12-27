import { randomBytes } from 'node:crypto'
import { connectorStates, type ConnectorName } from '../core/connect.ts'
import { authorizeUrl, callbackVerdict, ENDPOINTS, grantFrom, OAUTH_PROVIDERS, type Endpoints, isRedirect, pkceChallenge, unsupportedReason, wayBack, type OAuthProvider } from '../core/oauth.ts'
import { turnOff } from '../runtime/connector-switch.ts'
import { oauthApp, providerOf, TOKEN_URLS } from '../runtime/oauth-apps.ts'
import { slackAppMaker } from './slack-app-maker.ts'
import { readSettings, updateSecrets } from '../runtime/config-files.ts'

const TEN_MINUTES = 600_000
const NAMES: readonly string[] = ['github', 'browser', 'email', 'voice', 'siri', 'whatsapp', 'meeting', 'sms', 'slack', 'google']
const PROVIDER_NAMES: Record<OAuthProvider, string> = { slack: 'Slack', google: 'Google' }
const UNKNOWN = { refused: 'Kage has no sign-in waiting for this page, so this page changed nothing. Kage forgets a sign-in when it restarts, after ten minutes, and once it is used. Go back to Kage. If the account is not connected, press Try again.' }

type Flow = { envFile: string; now?: () => number; ttlMs?: number; fetch?: typeof fetch; endpoints?: Record<OAuthProvider, Endpoints & { token: string }>; github?: { start: () => Promise<Started> }; githubInstall?: () => string | undefined; connected?: (provider: OAuthProvider, state: 'on' | 'unset') => void; troubled?: (provider: OAuthProvider) => boolean }
type Pending = { provider: OAuthProvider; state: string; verifier: string; redirect: string; until: number }
type Started = { url: string } | { unsupported: string } | { refused: string }
type Finished = { connector: OAuthProvider; state: 'on' | 'unset' } | { refused: string }

export function connectFlow(o: Flow) {
  const now = o.now ?? Date.now, ttl = o.ttlMs ?? TEN_MINUTES, call = o.fetch ?? fetch
  const endpoints = o.endpoints ?? Object.fromEntries(OAUTH_PROVIDERS.map(p => [p, { ...ENDPOINTS[p], token: TOKEN_URLS[p] }])) as Record<OAuthProvider, Endpoints & { token: string }>
  const pending = new Map<string, Pending>(), makeSlackApp = slackAppMaker(o.envFile, call)

  function start(connector: unknown, redirect: unknown, pasted?: unknown): Started | Promise<Started> {
    if (typeof connector !== 'string' || !NAMES.includes(connector)) return { refused: `Kage cannot connect ${String(connector)}.` }
    if (connector === 'github') {
      const install = o.githubInstall?.()
      return install ? { url: install } : o.github ? o.github.start() : { refused: 'this hub cannot set up GitHub' }
    }
    const provider = providerOf(connector)
    if (!provider) return { unsupported: unsupportedReason(connector) ?? `${connector} has no sign-in.` }
    if (typeof redirect !== 'string' || !isRedirect(redirect)) return { refused: 'The sign-in must come back to the Kage app on this Mac.' }
    if (connectorStates(readSettings(o.envFile))[provider].state === 'on' && !o.troubled?.(provider)) return { refused: `${PROVIDER_NAMES[provider]} is already connected. Disconnect it first.` }
    if (provider === 'slack' && typeof pasted === 'string') return makeSlackApp(pasted).then(made => made ?? signIn(provider, redirect))
    return signIn(provider, redirect)
  }

  function signIn(provider: OAuthProvider, redirect: string): Started {
    const app = oauthApp(o.envFile, provider)
    if (!app) return { refused: `Kage has no ${PROVIDER_NAMES[provider]} sign-in app on this Mac yet, so it cannot connect ${PROVIDER_NAMES[provider]}.` }
    for (const [k, p] of pending) if (p.until <= now()) pending.delete(k)
    const back = wayBack(provider, redirect, randomBytes(24).toString('hex')), verifier = randomBytes(32).toString('base64url')
    pending.set(back.state, { provider, ...back, verifier, until: now() + ttl })
    return { url: authorizeUrl({ provider, clientId: app.clientId, ...back, team: app.team, challenge: pkceChallenge(verifier), endpoints: endpoints[provider] }) }
  }

  async function tokenFor(p: Pending, code: string) {
    const app = oauthApp(o.envFile, p.provider)!
    const form = new URLSearchParams({ code, client_id: app.clientId, redirect_uri: p.redirect, grant_type: 'authorization_code' })
    if (app.clientSecret) form.set('client_secret', app.clientSecret)
    if (endpoints[p.provider].pkce) form.set('code_verifier', p.verifier)
    const res = await call(endpoints[p.provider].token, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: form, signal: AbortSignal.timeout(15_000) })
    return (await res.json()) as Record<string, unknown>
  }

  async function finish(got: { state?: string; code?: string; error?: string }): Promise<Finished> {
    const p = got.state ? pending.get(got.state) : undefined
    if (!p || p.until <= now()) return UNKNOWN
    pending.delete(p.state)
    const verdict = callbackVerdict(p, got)
    if ('refused' in verdict) return verdict
    try {
      const grant = grantFrom(p.provider, await tokenFor(p, verdict.code))
      if ('refused' in grant) return grant
      const appToken = oauthApp(o.envFile, p.provider)?.appToken
      updateSecrets(o.envFile, s => ({ ...s, ...grant.secrets, ...grant.secrets.slack && { slack: { ...s.slack, ...appToken && { app: appToken }, ...grant.secrets.slack } } }))
      for (const [k, x] of pending) if (x.provider === p.provider) pending.delete(k)
      const state = connectorStates(readSettings(o.envFile))[p.provider].state === 'on' ? 'on' : 'unset'
      o.connected?.(p.provider, state)
      return { connector: p.provider, state }
    } catch (e) {
      return { refused: `${PROVIDER_NAMES[p.provider]} could not be reached (${(e as Error).name}). Try again.` }
    }
  }

  const off = (connector: string) => NAMES.includes(connector) ? turnOff(o.envFile, connector as ConnectorName) : { refused: `Kage cannot disconnect ${connector}.` }
  return { start, finish, off }
}
