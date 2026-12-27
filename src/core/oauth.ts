import { createHash } from 'node:crypto'
import { BOT_SCOPES, USER_SCOPES } from './slack-scopes.ts'

export type OAuthProvider = 'slack' | 'google'
export const OAUTH_PROVIDERS: readonly OAuthProvider[] = ['slack', 'google']

export const OAUTH_SCOPES = {
  google: ['openid', 'email', 'https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/calendar.readonly'],
  slack: BOT_SCOPES,
} as const

export type Endpoints = { authorize: string; pkce: boolean }
export const ENDPOINTS: Record<OAuthProvider, Endpoints> = {
  google: { authorize: 'https://accounts.google.com/o/oauth2/v2/auth', pkce: true },
  slack: { authorize: 'https://slack.com/oauth/v2/authorize', pkce: false },
}

export const REDIRECT_PATH = '/oauth/callback'
export const SLACK_RETURN = 'https://aloki-alok.github.io/kage/slack/'
const portOf = (redirect: string) => new URL(redirect).port
export const wayBack = (provider: OAuthProvider, redirect: string, random: string) =>
  provider === 'slack' ? { redirect: SLACK_RETURN, state: `${portOf(redirect)}-${random}` } : { redirect, state: random }
export const isRedirect = (url: string) => /^http:\/\/127\.0\.0\.1:\d{1,5}\/oauth\/callback$/.test(url)

export const pkceChallenge = (verifier: string) => createHash('sha256').update(verifier).digest('base64url')

type Link = { provider: OAuthProvider; clientId: string; redirect: string; state: string; challenge: string; team?: string | undefined; endpoints?: Endpoints }

export function authorizeUrl({ provider, clientId, redirect, state, challenge, team, endpoints = ENDPOINTS[provider] }: Link): string {
  const url = new URL(endpoints.authorize)
  const set = (k: string, v: string) => url.searchParams.set(k, v)
  set('client_id', clientId)
  set('redirect_uri', redirect)
  set('state', state)
  set('scope', OAUTH_SCOPES[provider].join(provider === 'slack' ? ',' : ' '))
  if (provider === 'slack') set('user_scope', USER_SCOPES.join(','))
  if (team) set('team', team)
  if (provider === 'google') { set('response_type', 'code'); set('access_type', 'offline'); set('prompt', 'consent') }
  if (endpoints.pkce) { set('code_challenge', challenge); set('code_challenge_method', 'S256') }
  return url.toString()
}

const safe = (s: string) => s.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 40)
const refused = (refused: string) => ({ refused })

export function callbackVerdict(pending: { provider: OAuthProvider; state: string }, got: { state?: string; code?: string; error?: string }): { code: string } | { refused: string } {
  if (!got.state || got.state !== pending.state) return refused('This sign-in did not start in Kage, so Kage ignored it.')
  if (got.error === 'access_denied') return refused('You declined the request, so nothing was connected.')
  if (got.error) return refused(`${pending.provider} refused the sign-in (${safe(got.error)}).`)
  return got.code ? { code: got.code } : refused(`${pending.provider} sent no code, so nothing was connected.`)
}

type SecretPatch = { google?: { access: string; refresh: string }; slack?: { bot: string; user: string } }
type Json = Record<string, unknown>
const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined)

export function grantFrom(provider: OAuthProvider, body: Json): { secrets: SecretPatch } | { refused: string } {
  const failed = (code: unknown) => refused(`${provider} refused the sign-in (${safe(text(code) ?? 'no_token')}).`)
  if (provider === 'slack') {
    const bot = text(body.access_token), user = text((body.authed_user as Json | undefined)?.access_token)
    return body.ok === true && bot && user ? { secrets: { slack: { bot, user } } } : failed(body.error)
  }
  const access = text(body.access_token)
  if (!access) return failed(body.error)
  const refresh = text(body.refresh_token)
  const granted = String(body.scope ?? '').split(' ')
  if (!OAUTH_SCOPES.google.every(s => granted.includes(s))) return refused('Google did not allow both Gmail and Calendar, so nothing was connected. Sign in again and keep every box ticked.')
  return refresh ? { secrets: { google: { access, refresh } } } : refused('Google sent no refresh token, so nothing was connected. Sign in again.')
}

const NO_SIGN_IN: Record<string, string> = {
  whatsapp: 'WhatsApp links by scanning a QR code from the WhatsApp bridge, and the app cannot show that code yet.',
  voice: 'Voice has no sign-in. It uses a token Kage makes for your voice agent.',
  siri: 'Siri has no sign-in. It uses a token Kage makes for your Shortcut.',
  browser: 'The browser links by installing the Kage extension in Chrome.',
  meeting: 'The meeting bot uses a token Kage makes, and has no sign-in.',
  email: 'Email uses an Amazon SES address, and has no sign-in.',
  sms: 'SMS uses your Twilio or Telnyx account keys, and has no sign-in.',
}
export const unsupportedReason = (connector: string) => NO_SIGN_IN[connector]
