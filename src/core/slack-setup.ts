import type { Config, Secrets } from './config.ts'
import type { SecretCommand } from './secret-commands.ts'
import { slackTransport } from './slack-transport.ts'

export const LOCAL_DM = 'DKAGE'
export const LOCAL_OWNER = 'local:owner'
export const LOCAL_BOT = 'local:kage'
export const LOCAL_TEAM = 'local:team'
export const SLACK_OFF = 'Slack is not connected on this computer. The owner can connect it in the Kage app'

export type SlackSetup = { kind: 'none' } | { kind: 'ready' } | { kind: 'partial'; reason: string }

export function slackSetup(c: Config, s: Secrets, failed: SecretCommand[]): SlackSetup {
  const broken = failed.find(f => f.path.startsWith('slack.'))
  if (broken) return { kind: 'partial', reason: `secrets.json ${broken.path}: its command failed or printed nothing` }
  if (!Object.values(s.slack ?? {}).some(Boolean)) return { kind: 'none' }
  const needed = ['user', 'bot', slackTransport({ config: c, secrets: s }) === 'http' ? 'signing' : 'app'] as const
  const missing = needed.find(k => !s.slack?.[k])
  return missing ? { kind: 'partial', reason: `slack.${missing} is missing in secrets.json` } : { kind: 'ready' }
}

const REFUSALS = new Set(['invalid_auth', 'not_authed', 'account_inactive', 'token_revoked', 'token_expired', 'not_allowed_token_type', 'workspace_mismatch'])

export function slackRefusal(error: unknown): string | undefined {
  const said = (error as { data?: { error?: unknown } } | undefined)?.data?.error
  return typeof said === 'string' && REFUSALS.has(said) ? `Slack refused the tokens (${said})` : undefined
}
