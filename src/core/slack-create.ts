export type SlackApp = { clientId: string; clientSecret: string; appToken: string; team?: string }

const PREFIX = 'xoxe.xoxp-'
const OLD_TOKEN = 'Slack did not take that token. It works for 12 hours: make a new one on the same page, then paste it here.'
export const OWN_APP = 'Open More ways to connect and choose Use my own app.'
const REASONS: Record<string, string> = {
  token_expired: OLD_TOKEN, invalid_auth: OLD_TOKEN, not_authed: OLD_TOKEN, token_revoked: OLD_TOKEN,
  access_denied: 'Your Slack workspace does not let you make apps. Ask a workspace admin to allow it.',
  ratelimited: 'Slack is busy. Wait a minute, then try again.',
}

export function pastedTokenProblem(pasted: string): string | undefined {
  if (pasted.startsWith('xoxe-')) return 'That is the Refresh Token. Copy the Access Token above it.'
  return /^xoxe\.xoxp-[\w-]+$/.test(pasted) ? undefined : `That is not the token Kage needs. It starts with ${PREFIX}. Copy the Access Token under Your App Configuration Tokens.`
}

const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined)

export function madeApp(body: Record<string, unknown>): { app: SlackApp } | { refused: string } {
  if (body.ok !== true) {
    const code = (text(body.error) ?? 'no_reason').replace(/[^\w]/g, '').slice(0, 40)
    return { refused: REASONS[code] ?? `Slack could not make the app (${code}). ${OWN_APP}` }
  }
  const { client_id, client_secret } = (body.credentials ?? {}) as Record<string, unknown>
  const clientId = text(client_id), clientSecret = text(client_secret), appToken = text(body.app_token)
  return clientId && clientSecret && appToken ? { app: { clientId, clientSecret, appToken } } : { refused: `Slack made the app but did not send every key Kage needs. ${OWN_APP}` }
}
