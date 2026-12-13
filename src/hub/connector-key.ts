import { KEY_FIELDS, connectorStates, withSecret, type ConnectorName } from '../core/connect.ts'
import { smsProvider } from '../core/sms.ts'
import { readSettings, updateConfig, updateSecrets } from '../runtime/config-files.ts'
import { turnedOn } from '../runtime/connector-switch.ts'
import type { smsCheck, SmsProvider } from '../connectors/sms-send.ts'

type ConnectorKeyResult = { ok: true; text: string } | { refused: string }
type SaverOptions = { envFile: string; reload: () => void; checkSms: (o: { provider: SmsProvider; accountSid?: string; token: string; from: string }) => Promise<Awaited<ReturnType<typeof smsCheck>>> }

const SLACK_PREFIX: Record<string, string> = { 'slack.bot': 'xoxb-', 'slack.user': 'xoxp-', 'slack.app': 'xapp-' }

async function saveKey(o: SaverOptions, connector: string, key: string, value: string): Promise<ConnectorKeyResult> {
  const field = (KEY_FIELDS[connector as ConnectorName] ?? []).find(f => f.key === key)
  if (!field) return { refused: `Kage does not take a ${key} for ${connector} here.` }
  const pasted = value.trim()
  if (!pasted || pasted.length > 512 || /\s/.test(pasted)) return { refused: 'Paste the key on its own, with no spaces. Nothing was saved.' }
  const prefix = SLACK_PREFIX[key]
  if (prefix && !pasted.startsWith(prefix)) return { refused: `That does not look like a ${field.label.toLowerCase()} (it starts with ${prefix}). Copy it again from api.slack.com. Nothing was saved.` }
  let note = ''
  if (connector === 'sms') {
    const sms = readSettings(o.envFile).config.connectors?.sms ?? {}, provider = smsProvider(sms)
    if (!sms.from) return { refused: 'Set the SMS number first: run kage connector on sms in a terminal. Nothing was saved.' }
    const verdict = await o.checkSms({ provider, accountSid: sms.accountSid ?? undefined, token: pasted, from: sms.from })
    if (verdict === 'auth') return { refused: 'The provider refused that key. Copy it again and paste it once more. Nothing was saved.' }
    if (verdict === 'number') return { refused: `That key works, but ${sms.from} is not a number on this account. Fix the number in a terminal with kage connector on sms. Nothing was saved.` }
    if (verdict === 'offline') note = ' Kage could not reach the provider to check it, so it is saved unchecked.'
  }
  const before = connector === 'sms' ? connectorStates(readSettings(o.envFile)).sms.state : undefined
  updateSecrets(o.envFile, s => withSecret(s, key, pasted))
  if (before === 'unset' && connectorStates(readSettings(o.envFile)).sms.state === 'on') updateConfig(o.envFile, c => turnedOn(c, 'sms', false))
  o.reload()
  return { ok: true, text: `${field.label} saved for ${connector}.${note}` }
}

export function connectorKeySaver(o: SaverOptions) {
  return async (connector: string, key: string, value: string): Promise<ConnectorKeyResult> => {
    try { return await saveKey(o, connector, key, value) } catch { return { refused: 'Kage could not save that key. Run kage doctor in a terminal and read what it says.' } }
  }
}
