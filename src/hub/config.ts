import { WebClient } from '@slack/web-api'
import { connectorRows, connectorStates, liveStates } from '../core/connect.ts'
import { jevRow } from '../core/jev.ts'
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
  const ok = checkSettings(settings.config, settings.secrets)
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
    slackHttp: slackTransport(settings) === 'http' ? { secret: settings.secrets.slack!.signing!, port: SLACK_PORT } : undefined,
    bot: new WebClient(settings.secrets.slack!.bot!, { logger, slackApiUrl: `${SLACK_API}/` }),
    user: new WebClient(settings.secrets.slack!.user!, { logger, slackApiUrl: `${SLACK_API}/` }),
  }
}

export function connectorSetupRows(envFile: string, loaded: { config: Config; secrets: Secrets }, trouble: Parameters<typeof connectorStates>[0]['trouble'] = {}, facts: Parameters<typeof liveStates>[1]['facts'] = {}) {
  let settings = loaded
  try { settings = readSettings(envFile) } catch (error) {
    log('could not read connector settings', error instanceof Error ? error.name : 'unknown error')
  }
  const states = liveStates(connectorStates({ config: settings.config, secrets: settings.secrets, trouble }), { boot: connectorStates(loaded), config: settings.config, facts })
  return [...connectorRows(states, settings.secrets, smsProvider(settings.config.connectors?.sms)), jevRow(settings.config.jev, settings.secrets.jevKey, loaded.secrets.jevKey)]
}
