import { randomBytes } from 'node:crypto'
import { dirname } from 'node:path'
import { optionOf, readOption, type OptionSpec } from '../core/app-options.ts'
import { KEY_FIELDS, withSecret, type ConnectorName } from '../core/connect.ts'
import { connectorKeySaver } from './connector-key.ts'
import { markClaudeTokenSaved } from '../runtime/claude-login.ts'
import { checkSettings } from '../core/config.ts'
import { slackSetup } from '../core/slack-setup.ts'
import { readSettings, setKey, updateSecrets, withKey } from '../runtime/config-files.ts'
import { isFolder } from '../runtime/config-watch.ts'

type Saved = { ok: true; text: string; made?: string } | { refused: string }
type SaverOptions = { envFile: string; reload: () => void; saveKey: (connector: string, key: string, value: string) => Promise<Saved> }

const LATER = 'Saved. Kage uses it once it finishes its current work.'

function makeToken(o: SaverOptions, spec: OptionSpec): Saved {
  const made = randomBytes(24).toString('hex')
  updateSecrets(o.envFile, s => withSecret(s, spec.key, made))
  o.reload()
  return { ok: true, text: 'Copy it now. Kage does not show it again.', made }
}

function startRefusal(envFile: string, key: string, value: unknown): string | undefined {
  const now = readSettings(envFile)
  const slack = slackSetup(now.config, now.secrets, now.failed()).kind === 'ready' ? 'required' : 'optional'
  if ('error' in checkSettings(now.config, now.secrets, slack)) return undefined
  const then = checkSettings(withKey(now.config, key, value), now.secrets, slack)
  if (!('error' in then)) return undefined
  const missing = KEY_FIELDS.slack?.find(f => then.error.startsWith(`${f.key} is missing`))
  const why = missing ? `the ${missing.label} for Slack is missing. Fill it in first` : then.error
  return `Kage could not start with that change, because ${why}. Nothing was saved.`
}

async function saveOption(o: SaverOptions, key: string, given: unknown): Promise<Saved> {
  const spec = optionOf(key)
  if (!spec) return { refused: 'That setting cannot be changed from the app.' }
  if (spec.kind === 'made') return given === true ? makeToken(o, spec) : { refused: 'Kage makes this token itself.' }
  const read = readOption(spec, given)
  if ('refused' in read) return read
  if (key === 'harness.cwd' && typeof read.value === 'string' && !isFolder(read.value)) return { refused: `${spec.label} is a folder that exists on this Mac. Nothing was saved.` }
  if (spec.kind === 'secret') {
    if (KEY_FIELDS[spec.group as ConnectorName]?.some(f => f.key === key)) return o.saveKey(spec.group, key, String(read.value))
    updateSecrets(o.envFile, s => withSecret(s, key, String(read.value)))
    if (key === 'claudeToken') markClaudeTokenSaved(dirname(o.envFile))
  } else {
    const refused = startRefusal(o.envFile, key, read.value)
    if (refused) return { refused }
    setKey(o.envFile, key, read.value)
  }
  o.reload()
  return { ok: true, text: LATER }
}

export function optionSaver(o: SaverOptions) {
  return async (key: string, given: unknown): Promise<Saved> => {
    try { return await saveOption(o, key, given) } catch (e) { return { refused: `Kage could not save that: ${(e as Error).message.replace(/^config\.json: /, '')}` } }
  }
}

export function appSavers(o: Parameters<typeof connectorKeySaver>[0]) {
  const connectorKey = connectorKeySaver(o)
  return { connectorKey, optionSet: optionSaver({ ...o, saveKey: connectorKey }) }
}
