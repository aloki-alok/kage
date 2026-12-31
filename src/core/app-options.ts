import type { Config, Secrets } from './config.ts'
import { PORTS, type ConnectorName } from './connect.ts'

type Kind = 'switch' | 'number' | 'text' | 'choice' | 'list' | 'secret' | 'made'
type Value = string | number | boolean
export type OptionSpec = { key: string; group: string; kind: Kind; label: string; hint?: string; fallback?: Value; min?: number; max?: number; choices?: readonly string[]; starts?: string; shape?: RegExp; why?: string; only?: [key: string, value: string] }
export type OptionRow = Omit<OptionSpec, 'shape' | 'only' | 'why' | 'starts'> & { value?: Value; saved?: boolean }

type More = Partial<Omit<OptionSpec, 'key' | 'group' | 'kind' | 'label'>>
const at = (group: string, prefix: string) => {
  const add = (kind: Kind) => (key: string, label: string, more: More = {}): OptionSpec => ({ key: prefix ? `${prefix}.${key}` : key, group, kind, label, ...more })
  return { on: add('switch'), count: (key: string, label: string, fallback: number, more: More = {}) => add('number')(key, label, { fallback, min: 1, max: 1_000_000, ...more }), text: add('text'), pick: add('choice'), list: add('list') }
}
const secret = (group: string, key: string, label: string, more: More = {}): OptionSpec => ({ key, group, kind: 'secret', label, ...more })
const made = (group: string, key: string, label: string, hint?: string): OptionSpec => ({ key, group, kind: 'made', label, ...hint && { hint } })
const port = { min: 1024, max: 65535 }
export const MODELS = ['haiku', 'sonnet', 'opus', 'fable'] as const
const phone = { shape: /^\+[1-9]\d{6,14}$/, why: 'is a number with a country code, like +14155550100' }
const address = { shape: /^[^\s@]+@[^\s@]+$/, why: 'is an email address' }

function connectorOptions(): OptionSpec[] {
  const sms = at('sms', 'connectors.sms'), email = at('email', 'connectors.email'), voice = at('voice', 'connectors.voice'), siri = at('siri', 'connectors.siri')
  const wa = at('whatsapp', 'connectors.whatsapp'), github = at('github', 'connectors.github'), browser = at('browser', 'connectors.browser'), meeting = at('meeting', 'connectors.meeting'), slack = at('slack', 'slack')
  const telnyx = { only: ['connectors.sms.provider', 'telnyx'] as [string, string] }, twilio = { only: ['connectors.sms.provider', 'twilio'] as [string, string] }
  const rows: Record<ConnectorName | 'jev', OptionSpec[]> = {
    slack: [
      secret('slack', 'slack.bot', 'Bot token', { starts: 'xoxb-' }), secret('slack', 'slack.user', 'User token', { starts: 'xoxp-' }), secret('slack', 'slack.app', 'App-level token', { starts: 'xapp-' }), secret('slack', 'slack.signing', 'Signing secret'),
      slack.pick('transport', 'Connection', { choices: ['auto', 'socket', 'http'], fallback: 'auto' }),
    ],
    sms: [
      sms.on('on', 'Text messages', { fallback: true }), sms.pick('provider', 'Provider', { choices: ['telnyx', 'twilio'], fallback: 'telnyx' }), sms.text('from', 'Sender number', phone),
      sms.text('publicUrl', 'Public address', { shape: /^https:\/\/\S+\/sms$/, why: 'is an https address that ends in /sms' }),
      sms.text('telnyxPublicKey', 'Telnyx public key', { ...telnyx, hint: 'In Telnyx, under Keys and Credentials.' }), secret('sms', 'telnyxApiKey', 'Telnyx API key', telnyx),
      sms.text('accountSid', 'Twilio account SID', twilio), secret('sms', 'twilioAuthToken', 'Twilio auth token', twilio),
      sms.count('perHour', 'Texts answered', 30), sms.count('perMinute', 'Campaign texts', 30), sms.count('port', 'Local port', PORTS.sms, port),
    ],
    email: [
      email.on('on', 'Email', { fallback: true }), email.text('address', 'Kage\'s address', address), email.text('ownerEmail', 'Your address', { ...address, hint: 'Only people at the same domain get replies.' }),
      email.text('queue', 'Mail queue address'), email.text('region', 'AWS region', { fallback: 'us-west-1' }), secret('email', 'aws.accessKeyId', 'AWS access key ID'), secret('email', 'aws.secretAccessKey', 'AWS secret access key'),
    ],
    voice: [
      voice.on('on', 'Voice calls', { fallback: true }), made('voice', 'voiceToken', 'Voice agent token'), voice.text('model', 'Call model', { choices: MODELS }),
      voice.count('max', 'Calls at once', 1), voice.count('perHour', 'New calls', 20), voice.count('port', 'Local port', PORTS.voice, port),
    ],
    siri: [siri.on('on', 'Siri', { fallback: true }), made('siri', 'siriToken', 'Shortcut token', 'Paste it into your Siri Shortcut.'), siri.count('waitSeconds', 'Siri waits', 20), siri.count('perHour', 'Requests', 30), siri.count('port', 'Local port', PORTS.siri, port)],
    whatsapp: [wa.on('on', 'WhatsApp', { fallback: true }), wa.pick('model', 'Reply model', { choices: MODELS, fallback: 'sonnet' }), wa.count('checkMinutes', 'Check every', 5), wa.text('wahaUrl', 'Bridge address', { fallback: 'http://127.0.0.1:3198', shape: /^https?:\/\/[^\s/]+\S*$/, why: 'is a web address that starts with http' }), wa.count('hookPort', 'Local port', 3199, port)],
    github: [github.text('login', 'Your GitHub username'), github.list('accounts', 'Accounts Kage acts on', { hint: 'One on each line.' }), github.count('perHour', 'Events answered', 20), github.count('port', 'Local port', PORTS.github, port)],
    browser: [browser.list('block', 'Sites Kage never reads', { hint: 'One on each line. Their subdomains count too.' }), browser.count('port', 'Local port', PORTS.browser, port)],
    jev: [secret('jev', 'jevKey', 'TypeSafe API key')],
    meeting: [made('meeting', 'meetingToken', 'Transcript token', 'Give it to your note taker, so it can send transcripts.'), meeting.count('perHour', 'Transcripts', 10), meeting.count('port', 'Local port', PORTS.meeting, port)],
    google: [],
  }
  return Object.values(rows).flat()
}

function workOptions(): OptionSpec[] {
  const work = at('work', 'harness'), jobs = at('jobs', 'harness'), kagelets = at('kagelets', 'kagelets'), away = at('away', 'afk'), privacy = at('privacy', ''), updates = at('updates', ''), limits = at('limits', '')
  const cap = { min: 0 }
  return [
    work.count('maxSessions', 'Chats at once', 4, { max: 50 }), work.count('idleMinutes', 'Close quiet chats after', 30, { hint: 'A chat with nothing new for this long closes. The next message opens it again.' }), work.text('cwd', 'Work folder'), work.pick('sandbox', 'Protected shell', { choices: ['teammates', 'true', 'false'], fallback: 'teammates', hint: 'Runs commands where they cannot read your keys. Pick whose chats get it.' }),
    work.on('leanSessions', 'Lighter guest chats', { fallback: true, hint: 'A chat with someone else starts without your Claude Code setup.' }), work.count('rotateTokens', 'Fresh session after', 200000, { max: 1_000_000, min: 20_000 }),
    jobs.text('jobModel', 'Schedule model', { choices: MODELS }), jobs.count('jobCatchUpHours', 'Run missed jobs within', 12, { min: 0 }), jobs.on('jobLaneDefault', 'Separate schedule chats', { fallback: true }), jobs.count('jobFreshEvery', 'Fresh start every', 20, { min: 0 }),
    kagelets.count('max', 'Most kagelets', 10), kagelets.count('needsPerDay', 'Kagelet questions', 5, { min: 0 }), kagelets.count('incidentsPerHour', 'Failure messages', 5), kagelets.count('turnStallMinutes', 'Stuck run ends after', 20),
    { ...limits.count('jobs.dailyUsd', 'Scheduled work', 0, cap), fallback: undefined }, { ...limits.count('kagelets.dailyUsd', 'One kagelet', 0, cap), fallback: undefined }, { ...limits.count('kagelets.totalDailyUsd', 'All kagelets', 0, cap), fallback: undefined },
    away.on('on', 'Stand in for me', { fallback: true, hint: 'Tell Kage you are stepping away, and it answers simple questions for you. It stops when you say you are back, or after 12 hours if you gave no time.' }), away.pick('model', 'Stand-in model', { choices: MODELS, fallback: 'sonnet' }),
    privacy.on('telemetry.on', 'Send usage counts', { fallback: true, hint: 'Counts and error codes only, never your words.' }), privacy.on('report.enabled', 'Offer bug reports', { fallback: true }), privacy.list('report.redact', 'Words to redact'),
    privacy.on('askOtherAgents', 'Ask others\' agents', { fallback: true, hint: 'Only agents you listed.' }), privacy.on('fastSearch', 'Fast web search', { fallback: false, hint: 'Sends the words of a search to Parallel, or to Exa when Parallel does not answer. Off, only Claude searches the web.' }), updates.on('autoUpdate', 'Update by itself', { fallback: true }),
    secret('claude', 'claudeToken', 'Kage\'s Claude token', { starts: 'sk-ant-oat', hint: 'Optional. Without one, your own Claude sign-in is used.' }),
  ]
}

export const APP_OPTIONS: readonly OptionSpec[] = [...connectorOptions(), ...workOptions()]

export const optionOf = (key: string) => APP_OPTIONS.find(o => o.key === key)

const inside = (bag: unknown, key: string) => key.split('.').reduce<unknown>((x, k) => (typeof x === 'object' && x !== null && Object.hasOwn(x, k) ? (x as Record<string, unknown>)[k] : undefined), bag)

function shown(raw: unknown): Value | undefined {
  if (Array.isArray(raw)) return raw.join('\n')
  return typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean' ? raw : undefined
}

export function optionRows({ config, secrets }: { config: Config; secrets: Secrets }): OptionRow[] {
  const isSecret = (o: OptionSpec) => o.kind === 'secret' || o.kind === 'made'
  const fits = (o: OptionSpec) => !o.only || (inside(config, o.only[0]) ?? optionOf(o.only[0])?.fallback) === o.only[1]
  return APP_OPTIONS.filter(fits).map(({ shape: _shape, only: _only, why: _why, starts: _starts, ...row }) => {
    if (isSecret(row)) return { ...row, saved: Boolean(inside(secrets, row.key)) }
    const now = shown(inside(config, row.key)), value = row.kind === 'choice' && now !== undefined ? String(now) : now
    return value === undefined ? row : { ...row, value }
  })
}

type Read = { value: unknown } | { refused: string }
const refuse = (o: OptionSpec, why: string): Read => ({ refused: `${o.label} ${why}. Nothing was saved.` })

function readNumber(o: OptionSpec, given: unknown): Read {
  const n = typeof given === 'number' ? given : Number(given), { min = 0, max = 1_000_000 } = o, whole = !/Usd$/.test(o.key)
  return typeof given === 'boolean' || !Number.isFinite(n) || n < min || n > max || (whole && !Number.isInteger(n)) ? refuse(o, `is a ${whole ? 'whole ' : ''}number from ${min} to ${max}`) : { value: n }
}

function readText(o: OptionSpec, text: string): Read {
  if (/[\r\n]/.test(text)) return refuse(o, 'is one line')
  if (o.shape && !o.shape.test(text)) return refuse(o, o.why ?? 'is not right')
  if (o.starts && !text.startsWith(o.starts)) return refuse(o, `starts with ${o.starts}`)
  return o.kind === 'secret' && /\s/.test(text) ? refuse(o, 'has no spaces in it') : { value: text }
}

export function readOption(o: OptionSpec, given: unknown): Read {
  if (o.kind === 'switch') return typeof given === 'boolean' ? { value: given } : refuse(o, 'is on or off')
  const text = typeof given === 'string' ? given.trim() : given
  if (text === '') return o.kind === 'secret' || o.kind === 'choice' ? refuse(o, 'cannot be empty') : { value: undefined }
  if (o.kind === 'number') return readNumber(o, text)
  if (typeof text !== 'string' || text.length > 4096) return refuse(o, 'is text')
  if (o.kind === 'list') return { value: text.split(/[\n,]/).map(l => l.trim()).filter(Boolean) }
  if (o.kind === 'choice') return o.choices?.includes(text) ? { value: text === 'true' || text === 'false' ? text === 'true' : text } : refuse(o, `is one of ${o.choices?.join(', ')}`)
  return readText(o, text)
}
