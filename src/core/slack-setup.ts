import type { Config, Secrets } from './config.ts'
import type { SecretCommand } from './secret-commands.ts'
import { slackTransport } from './slack-transport.ts'

export const LOCAL_DM = 'DKAGE'
export const LOCAL_OWNER = 'local:owner'
export const LOCAL_BOT = 'local:kage'
export const LOCAL_TEAM = 'local:team'
export const SLACK_OFF = 'Slack is not connected on this computer. The owner can connect it in the Kage app'

export type SlackSetup = { kind: 'none' } | { kind: 'ready' } | { kind: 'partial'; reason: string; retry?: string[] }

export function slackSetup(c: Config, s: Secrets, failed: SecretCommand[]): SlackSetup {
  const needed = ['user', 'bot', slackTransport({ config: c, secrets: s }) === 'http' ? 'signing' : 'app'] as const
  const broken = failed.filter(f => f.path.startsWith('slack.'))
  if (broken.length) return failedCommands(broken, needed.every(k => s.slack?.[k] || broken.some(f => f.path === `slack.${k}`)))
  if (!Object.values(s.slack ?? {}).some(Boolean)) return { kind: 'none' }
  const missing = needed.find(k => !s.slack?.[k])
  return missing ? { kind: 'partial', reason: `slack.${missing} is missing in secrets.json` } : { kind: 'ready' }
}

function failedCommands(broken: SecretCommand[], enough: boolean): SlackSetup {
  const reason = `secrets.json ${broken[0]!.path}: its command failed or printed nothing`
  return { kind: 'partial', reason, ...enough && { retry: broken.map(f => f.command) } }
}

const REFUSALS = new Set([
  'invalid_auth', 'not_authed', 'account_inactive', 'token_revoked', 'token_expired', 'not_allowed_token_type', 'workspace_mismatch',
  'team_disabled', 'user_removed_from_team', 'missing_scope', 'no_permission', 'access_denied', 'forbidden_team',
  'team_access_not_granted', 'ekm_access_denied', 'enterprise_is_restricted', 'two_factor_setup_required',
])

export function slackRefusal(error: unknown): string | undefined {
  const said = (error as { data?: { error?: unknown } } | undefined)?.data?.error
  return typeof said === 'string' && REFUSALS.has(said) ? `Slack refused the tokens (${said})` : undefined
}
