import { WebClient } from '@slack/web-api'
import { connectorRows, connectorStates } from '../core/connect.ts'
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
    liveClients: (keep: () => Keep | undefined) => {
      const options = { logger, slackApiUrl: `${SLACK_API}/`, fetch: keepingLocal(keep) }
      return { bot: new WebClient(settings.secrets.slack!.bot!, options), user: new WebClient(settings.secrets.slack!.user!, options) }
    },
  }
}

export function connectorSetupRows(envFile: string, loaded: { config: Config; secrets: Secrets }, trouble: Parameters<typeof connectorStates>[0]['trouble'] = {}) {
  let settings = loaded
  try { settings = readSettings(envFile) } catch (error) {
    log('could not read connector settings', error instanceof Error ? error.name : 'unknown error')
  }
  return connectorRows(connectorStates({ config: settings.config, secrets: settings.secrets, trouble }), settings.secrets, smsProvider(settings.config.connectors?.sms))
}
