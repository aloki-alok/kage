import { WebClient } from '@slack/web-api'
import { connectorRows, connectorStates, liveStates } from '../core/connect.ts'
import { jevRow } from '../core/jev.ts'
import { slackAppLink } from '../core/slack-manifest.ts'
import { slackSetup } from '../core/slack-setup.ts'
import { keepingLocal, type Keep } from '../connectors/slack/absent.ts'
import { smsProvider } from '../core/sms.ts'
import { checkSettings, type Config, type Secrets } from '../core/config.ts'
import { SLACK_PORT, slackTransport } from '../core/slack-transport.ts'
import { envFilePath, readSettings, SLACK_API } from '../runtime/config-files.ts'
import { log, logger } from '../runtime/log.ts'
import { noteExit } from '../runtime/hub-log.ts'
import { dirname } from 'node:path'

export function load() {
  const ENV_FILE = envFilePath()
  let settings
  try { settings = readSettings(ENV_FILE) } catch (e) { log((e as Error).message); noteExit(dirname(ENV_FILE), 'crash', e); process.exit(1) }
  for (const f of settings.failed()) log(`secrets.json ${f.path} is unset: its command failed or printed nothing (${f.command})`)
  const ok = checkSettings(settings.config, settings.secrets, 'optional')
  if ('error' in ok) {
    log(`${ok.error} (${ENV_FILE})`)
    noteExit(dirname(ENV_FILE), 'crash', `settings refused: ${ok.error}`)
    process.exit(1)
  }
  const { name: NAME, teammates: TEAMMATES, trusted: TRUSTED_PEOPLE, emails: TEAMMATE_EMAILS, apps: TRUSTED_APPS } = ok
  return {
    ENV_FILE,
    config: settings.config,
    secrets: settings.secrets,
    NAME,
    Title: NAME[0]!.toUpperCase() + NAME.slice(1),
    TEAMMATES,
    TRUSTED_PEOPLE,
    TEAMMATE_EMAILS,
    TRUSTED_APPS,
    slack: slackSetup(settings.config, settings.secrets, settings.failed()),
    slackHttp: slackTransport(settings) === 'http' && settings.secrets.slack?.signing ? { secret: settings.secrets.slack.signing, port: SLACK_PORT } : undefined,
    liveClients: (keep: () => Keep | undefined, fetch = keepingLocal(keep)) => {
      const options = { logger, slackApiUrl: `${SLACK_API}/`, fetch }
      return { app: new WebClient(settings.secrets.slack?.app ?? undefined, options), bot: new WebClient(settings.secrets.slack!.bot!, options), user: new WebClient(settings.secrets.slack!.user!, options) }
    },
  }
}

export const slackReached = () => fetch(`${SLACK_API}/api.test`, { signal: AbortSignal.timeout(5_000) }).then(r => r.status < 500, () => false)

export function connectorSetupRows(envFile: string, loaded: Parameters<typeof connectorStates>[0], trouble: Parameters<typeof connectorStates>[0]['trouble'] = {}, facts: Parameters<typeof liveStates>[1]['facts'] = {}) {
  let settings: { config: Config; secrets: Secrets } = loaded
  try { settings = readSettings(envFile) } catch (error) {
    log('could not read connector settings', error instanceof Error ? error.name : 'unknown error')
  }
  const states = liveStates(connectorStates({ config: settings.config, secrets: settings.secrets, trouble }), { boot: connectorStates(loaded), config: settings.config, facts })
  const { bot, user } = settings.secrets.slack ?? {}
  const create = states.slack.state === 'unset' && !(bot && user) && slackTransport(settings) === 'socket' ? slackAppLink(settings.config.name ?? 'kage') : undefined
  const rows = connectorRows(states, settings.secrets, smsProvider(settings.config.connectors?.sms))
  return [...rows.map(row => ({ ...row, ...row.name === 'slack' && create && { create } })), jevRow(settings.config.jev, settings.secrets.jevKey, loaded.secrets.jevKey)]
}
