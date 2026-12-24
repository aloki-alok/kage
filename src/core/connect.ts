import type { Config, Secrets } from './config.ts'
import type { Line } from './doctor.ts'
import { smsProvider } from './sms.ts'

export const PORTS = { voice: 8787, github: 8789, meeting: 8790, browser: 8791, sms: 8793, siri: 8794 } as const

export type ConnectorName = 'github' | 'browser' | 'email' | 'voice' | 'siri' | 'whatsapp' | 'meeting' | 'sms' | 'slack' | 'google'
type ConnectorState = { state: 'on' } | { state: 'off' } | { state: 'trouble'; reason: string } | { state: 'waiting'; reason: string } | { state: 'unset'; missing: string[]; partial: boolean }
type Trouble = Partial<Record<ConnectorName, string>>

const need = (settings: [string, unknown][], turnedOff = false): ConnectorState => {
  const missing = settings.filter(([, v]) => !v).map(([k]) => k)
  return turnedOff ? { state: 'off' } : missing.length ? { state: 'unset', missing, partial: missing.length < settings.length } : { state: 'on' }
}

export function connectorStates({ config, secrets, trouble = {} }: { config: Config; secrets: Secrets; trouble?: Trouble }): Record<ConnectorName, ConnectorState> {
  const states = connectorStatesOf({ config, secrets })
  for (const [name, reason] of Object.entries(trouble) as [ConnectorName, string][]) if (states[name].state === 'on' || name === 'slack') states[name] = { state: 'trouble', reason }
  return states
}

function connectorStatesOf({ config, secrets }: { config: Config; secrets: Secrets }): Record<ConnectorName, ConnectorState> {
  const c = config.connectors ?? {}
  const githubApp = need([['connectors.github.app.id', c.github?.app], ['connectors.github.login', c.github?.login], ['connectors.github.userId', c.github?.userId], ['githubAppKey', secrets.githubAppKey], ['githubSecret', secrets.githubSecret]])
  return {
    github: githubApp,
    browser: need([['browserToken', secrets.browserToken]]),
    email: need([['connectors.email.address', c.email?.address], ['connectors.email.queue', c.email?.queue], ['connectors.email.ownerEmail', c.email?.ownerEmail]], c.email?.on === false),
    voice: need([['voiceToken', secrets.voiceToken]], c.voice?.on === false),
    siri: need([['siriToken', secrets.siriToken]], c.siri?.on === false),
    whatsapp: need([['waha.WAHA_API_KEY', secrets.waha?.WAHA_API_KEY], ['waha.WHATSAPP_HOOK_HMAC_KEY', secrets.waha?.WHATSAPP_HOOK_HMAC_KEY]], c.whatsapp?.on === false),
    meeting: need([['meetingToken', secrets.meetingToken]]),
    sms: need([['connectors.sms.from', c.sms?.from], ['connectors.sms.publicUrl', c.sms?.publicUrl], ...smsKeys(c.sms, secrets)], c.sms?.on === false),
    slack: need([['slack.bot', secrets.slack?.bot], ['slack.user', secrets.slack?.user], ['slack.app', secrets.slack?.app ?? secrets.slack?.signing]]),
    google: need([['google.access', secrets.google?.access], ['google.refresh', secrets.google?.refresh]]),
  }
}

type LiveFacts = { tunnelUp?: boolean; voiceHeard?: boolean; chromeConnected?: boolean; githubInstalls?: number }

const AT_RESTART = 'Saved. Kage starts it by itself once no task is running.'

function voiceAddress(config: Config, tunnelUp: boolean | undefined) {
  const route = `http://127.0.0.1:${config.connectors?.voice?.port || PORTS.voice}/`
  return tunnelUp !== false && config.tunnel?.provider === 'tailscale' && (config.tunnel.targets ?? []).some(t => t.startsWith(route))
}

const NOT_LIVE: Partial<Record<ConnectorName, (config: Config, f: LiveFacts) => string | false>> = {
  browser: (_, f) => f.chromeConnected === false && 'Chrome is not connected now. Open Chrome, or open Settings and press Pair Chrome again.',
  voice: (config, f) => !f.voiceHeard && !voiceAddress(config, f.tunnelUp) && 'Calls have no public address from Kage, so they may not arrive. Open Settings and press Open under Public address.',
  github: (_, f) => f.githubInstalls === 0 && 'The GitHub app is not installed on any account yet. Press Install on GitHub.',
}

export function liveStates(now: Record<ConnectorName, ConnectorState>, o: { boot: Record<ConnectorName, ConnectorState>; config: Config; facts: LiveFacts }): Record<ConnectorName, ConnectorState> {
  const states = { ...now }
  for (const name of Object.keys(now) as ConnectorName[]) {
    if (now[name].state !== 'on') continue
    const reason = o.boot[name].state !== 'on' ? AT_RESTART : NOT_LIVE[name]?.(o.config, o.facts)
    if (reason) states[name] = { state: 'waiting', reason }
  }
  return states
}

const smsKeys = (sms: NonNullable<Config['connectors']>['sms'], secrets: Secrets): [string, unknown][] => smsProvider(sms) === 'twilio'
  ? [['connectors.sms.accountSid', sms?.accountSid], ['twilioAuthToken', secrets.twilioAuthToken]]
  : [['connectors.sms.telnyxPublicKey', sms?.telnyxPublicKey], ['telnyxApiKey', secrets.telnyxApiKey]]

const WALKED: ConnectorName[] = ['github', 'browser']
const SIGNED_IN: ConnectorName[] = ['slack', 'google']
const DOCS: Record<ConnectorName, string> = { github: 'Voice and calls', browser: 'Voice and calls', email: 'Email', voice: 'Voice and calls', siri: 'Ask Kage from Siri', whatsapp: 'WhatsApp', meeting: 'Voice and calls', sms: 'SMS', slack: 'Slack and identity', google: 'Connect Google, GitHub and Slack from the app' }
const and = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

export function connectorStep(name: ConnectorName, s: ConnectorState): string {
  if (s.state === 'on') return ''
  if (s.state === 'trouble' || s.state === 'waiting') return s.reason
  if (s.state === 'off') return `run kage connector on ${name} to turn it back on`
  if (SIGNED_IN.includes(name)) return `connect it from the Kage app, or in docs/settings.md, "${DOCS[name]}"`
  if (WALKED.includes(name)) return `run kage connector on ${name}`
  return `needs ${and(s.missing)}: run kage connector on ${name} in a terminal to be asked (docs/settings.md, "${DOCS[name]}")`
}

type KeyField = { key: string; label: string }

export const KEY_FIELDS: Partial<Record<ConnectorName, KeyField[]>> = {
  slack: [
    { key: 'slack.bot', label: 'Bot token' },
    { key: 'slack.user', label: 'User token' },
    { key: 'slack.app', label: 'App-level token' },
    { key: 'slack.signing', label: 'Signing secret' },
  ],
  sms: [
    { key: 'telnyxApiKey', label: 'Telnyx API key' },
    { key: 'twilioAuthToken', label: 'Twilio auth token' },
  ],
}

const secretAtPath = (secrets: Secrets, key: string): unknown => {
  const [head, sub] = key.split('.') as [string, string | undefined]
  const bag = (secrets as Record<string, unknown>)[head]
  return sub ? (bag && typeof bag === 'object' ? (bag as Record<string, unknown>)[sub] : undefined) : bag
}

export function withSecret<T extends Record<string, unknown>>(s: T, key: string, value: string): T {
  const [head, sub] = key.split('.') as [string, string | undefined]
  return sub ? { ...s, [head]: { ...(s[head] as object | undefined), [sub]: value } } : { ...s, [head]: value }
}

export function connectorRows(states: ReturnType<typeof connectorStates>, secrets?: Secrets, provider?: string) {
  const connectors = Object.entries(states) as [ConnectorName, ConnectorState][]
  return connectors.map(([name, state]) => {
    const fields = name === 'sms' && provider ? (KEY_FIELDS.sms ?? []).filter(f => f.key.toLowerCase().startsWith(provider)) : KEY_FIELDS[name] ?? []
    const offered = state.state === 'unset' && secrets ? fields.filter(f => !secretAtPath(secrets, f.key)) : []
    return {
      name, state: state.state, ...(state.state === 'unset' && { missing: state.missing }), ...((state.state === 'trouble' || state.state === 'waiting') && { reason: state.reason }), step: connectorStep(name, state), ...(offered.length && { keys: offered }),
    }
  })
}

export const connectLines = (states: Record<ConnectorName, ConnectorState>) =>
  connectorRows(states).map(({ name, state, step }) => `${state.padEnd(7)}${name.padEnd(10)}${step}`.trimEnd())

export const OFF_NOTES: Partial<Record<ConnectorName, string>> = {
  browser: 'The extension stays in Chrome until you remove it at chrome://extensions.',
  email: 'The SES receiving rule and the SQS queue stay in AWS until you delete them there.',
  voice: 'Its public route stays open until you run kage tunnel on.',
  siri: 'Its tailnet route stays open until you run kage tunnel on. Your Shortcut keeps the token until you delete it.',
  whatsapp: 'The WAHA bridge keeps running in Docker until you stop its container.',
  sms: "The number keeps its webhook at your provider until you change it there.",
  google: 'The grant stays in your Google account until you remove it at myaccount.google.com/permissions.',
  github: 'The sign-in stays in your GitHub settings until you revoke it at github.com/settings/applications.',
}

export const halfSetLines = (states: Record<ConnectorName, ConnectorState>): Line[] =>
  Object.entries(states).flatMap(([name, s]) => s.state === 'unset' && s.partial ? [{ kind: 'fail' as const, text: `${name} is half set up: ${connectorStep(name as ConnectorName, s)}`, app: { say: `${name} is half set up. Finish it in Connectors.` } }] : [])

export type Ask = { key: string; question: string; kind: 'plain' | 'secret' | 'made'; show?: boolean; choices?: string[]; check?: (value: string) => string | undefined }

const e164 = (v: string) => /^\+[1-9]\d{6,14}$/.test(v) ? undefined : 'Type the number in E.164: a plus, the country code and the number, like +14155550100.'
const ASKS: Record<string, Omit<Ask, 'key'>[]> = {
  'connectors.email.address': [{ kind: 'plain', question: 'Which address do people write to, to reach Kage?' }],
  'connectors.email.queue': [{ kind: 'plain', question: "The SQS queue URL that receives that address's mail:" }],
  'connectors.email.ownerEmail': [{ kind: 'plain', question: 'Your own email address (Kage replies only to its domain):' }],
  voiceToken: [{ kind: 'made', show: true, question: 'the voice agent sends it as Authorization: Bearer <token>' }],
  siriToken: [{ kind: 'made', show: true, question: 'the Siri Shortcut sends it as Authorization: Bearer <token>' }],
  meetingToken: [{ kind: 'made', show: true, question: 'post each transcript with Authorization: Bearer <token>' }],
  'waha.WAHA_API_KEY': [{ kind: 'made', question: 'the WhatsApp bridge API key, written to its container at each start' }],
  'waha.WHATSAPP_HOOK_HMAC_KEY': [{ kind: 'made', question: 'the key that signs what the WhatsApp bridge posts to Kage' }],
  'connectors.sms.from': [{ kind: 'plain', question: 'The number Kage texts from, like +14155550100:', check: e164 }],
  'connectors.sms.publicUrl': [{ kind: 'plain', question: 'The public URL that reaches Kage for texts, ending in /sms:', check: v => /^https:\/\/\S+\/sms$/.test(v) ? undefined : 'Type an https URL that ends in /sms.' }],
  'connectors.sms.accountSid': [{ kind: 'plain', question: 'Your Twilio account SID (it starts with AC):' }],
  twilioAuthToken: [{ kind: 'secret', question: 'Your Twilio auth token:' }],
  'connectors.sms.telnyxPublicKey': [{ kind: 'plain', question: 'The Telnyx public key that signs its webhooks (Keys and Credentials):' }],
  telnyxApiKey: [{ kind: 'secret', question: 'Your Telnyx API key:' }],
}

export const connectAsks = (missing: string[]): Ask[] =>
  missing.flatMap(key => (ASKS[key] ?? []).map(a => ({ key, ...a })))

const oneOf = (choices: string[]) => (v: string) => choices.includes(v) ? undefined : `Type ${choices.join(' or ')}.`

export function choiceAsk(name: ConnectorName, config: Config): Ask | undefined {
  if (name !== 'sms' || config.connectors?.sms?.provider) return undefined
  const choices = ['telnyx', 'twilio']
  return { key: 'connectors.sms.provider', kind: 'plain', choices, question: `Which SMS provider sends Kage's texts (${choices.join(' or ')})?`, check: oneOf(choices) }
}
