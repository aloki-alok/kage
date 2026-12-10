import { connectorStates, OFF_NOTES, type ConnectorName } from '../core/connect.ts'
import type { Config } from '../core/config.ts'
import { readSettings, updateConfig, updateSecrets } from './config-files.ts'

type Result = { text: string } | { refused: string }
const SWITCHED = ['email', 'voice', 'siri', 'whatsapp', 'sms'] as const

export function turnedOn(c: Config, name: (typeof SWITCHED)[number], off: boolean): Config {
  const { on: _, ...rest } = c.connectors?.[name] ?? {}
  return { ...c, connectors: { ...c.connectors, [name]: off ? { ...rest, on: false } : rest } }
}

function withoutGithub(envFile: string, appSlug: string | undefined): string {
  updateSecrets(envFile, ({ githubAppKey: _k, githubSecret: _s, githubToken: _t, ...x }) => x)
  updateConfig(envFile, c => {
    const { app: _, ...rest } = c.connectors?.github ?? {}
    return { ...c, connectors: { ...c.connectors, github: rest } }
  })
  return appSlug
    ? `github is off. The app @${appSlug} stays on GitHub until you delete it: https://github.com/apps/${appSlug}, then App settings, Advanced, Delete. Then kage tunnel on closes its public address.`
    : `github is off. ${OFF_NOTES.github}`
}

function switchOff(envFile: string, name: ConnectorName): string {
  if (name === 'browser') updateSecrets(envFile, ({ browserToken: _, ...s }) => s)
  else if (name === 'google') updateSecrets(envFile, ({ google: _, ...s }) => s)
  else updateConfig(envFile, c => turnedOn(c, name as (typeof SWITCHED)[number], true))
  return `${name} is off. ${OFF_NOTES[name] ?? ''}`.trim()
}

export function turnOff(envFile: string, name: ConnectorName): Result {
  const settings = readSettings(envFile)
  const gh = settings.config.connectors?.github ?? {}
  if (name === 'slack') return { refused: 'Slack is how Kage hears you, so it cannot be turned off here.' }
  if (name === 'github') {
    if (!gh.app && !settings.secrets.githubToken) return { text: 'github is not set up, so it is off already.' }
    try { return { text: withoutGithub(envFile, gh.app?.slug) } } catch (e) { return { refused: (e as Error).message } }
  }
  const before = connectorStates(settings)[name]
  if (before.state === 'unset' && !before.partial) return { text: `${name} is not set up, so it is off already.` }
  if (before.state === 'off') return { text: `${name} is off already.` }
  if (name === 'meeting') return { refused: 'The meeting bot has no off switch yet. Remove meetingToken from secrets.json to turn it off.' }
  try { return { text: switchOff(envFile, name) } } catch (e) { return { refused: (e as Error).message } }
}
