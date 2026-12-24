import type { Config, Secrets } from './config.ts'
import { PORTS } from './connect.ts'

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
const made = (group: string, key: string, label: string, hint: string): OptionSpec => ({ key, group, kind: 'made', label, hint })
const port = { min: 1024, max: 65535 }
const MODELS = ['haiku', 'sonnet', 'opus', 'fable'] as const
const phone = { shape: /^\+[1-9]\d{6,14}$/, why: 'is a number with a country code, like +14155550100' }
const address = { shape: /^[^\s@]+@[^\s@]+$/, why: 'is an email address' }

function connectorOptions(): OptionSpec[] {
  const sms = at('sms', 'connectors.sms'), email = at('email', 'connectors.email'), voice = at('voice', 'connectors.voice'), siri = at('siri', 'connectors.siri')
  const wa = at('whatsapp', 'connectors.whatsapp'), github = at('github', 'connectors.github'), browser = at('browser', 'connectors.browser'), meeting = at('meeting', 'connectors.meeting'), slack = at('slack', 'slack')
  const telnyx = { only: ['connectors.sms.provider', 'telnyx'] as [string, string] }, twilio = { only: ['connectors.sms.provider', 'twilio'] as [string, string] }
  return [
    secret('slack', 'slack.bot', 'Bot token', { starts: 'xoxb-' }), secret('slack', 'slack.user', 'User token', { starts: 'xoxp-' }), secret('slack', 'slack.app', 'App-level token', { starts: 'xapp-' }), secret('slack', 'slack.signing', 'Signing secret'),
    slack.pick('transport', 'How Slack reaches Kage', { choices: ['auto', 'socket', 'http'], fallback: 'auto', hint: 'Auto fits almost everyone.' }),
    sms.on('on', 'Text messages', { fallback: true }), sms.pick('provider', 'Provider', { choices: ['telnyx', 'twilio'], fallback: 'telnyx' }), sms.text('from', 'Number Kage texts from', phone),
    sms.text('publicUrl', 'Public address', { shape: /^https:\/\/\S+\/sms$/, why: 'is an https address that ends in /sms' }),
    sms.text('telnyxPublicKey', 'Telnyx public key', { ...telnyx, hint: 'In Telnyx, under Keys and Credentials.' }), secret('sms', 'telnyxApiKey', 'Telnyx API key', telnyx),
    sms.text('accountSid', 'Twilio account SID', { ...twilio, hint: 'It starts with AC.' }), secret('sms', 'twilioAuthToken', 'Twilio auth token', twilio),
    sms.count('perHour', 'Texts answered an hour', 30), sms.count('perMinute', 'Campaign texts a minute', 30), sms.count('port', 'Local port', PORTS.sms, port),
    email.on('on', 'Email', { fallback: true }), email.text('address', 'Address people write to', address), email.text('ownerEmail', 'Your own address', { ...address, hint: 'Kage replies only to people at its domain.' }),
    email.text('queue', 'Mail queue address'), email.text('region', 'AWS region', { fallback: 'us-west-1' }), secret('email', 'aws.accessKeyId', 'AWS access key ID'), secret('email', 'aws.secretAccessKey', 'AWS secret access key'),
    voice.on('on', 'Voice calls', { fallback: true }), made('voice', 'voiceToken', 'Voice agent token', 'Your voice agent sends it with each request.'), voice.text('model', 'Model on calls', { choices: MODELS, hint: 'Empty uses the same model as your chats.' }),
    voice.count('max', 'Calls at a time', 1), voice.count('perHour', 'New calls an hour', 20), voice.count('port', 'Local port', PORTS.voice, port),
    siri.on('on', 'Siri', { fallback: true }), made('siri', 'siriToken', 'Shortcut token', 'Paste it into your Siri Shortcut.'), siri.count('waitSeconds', 'Seconds Siri waits', 20), siri.count('perHour', 'Requests an hour', 30), siri.count('port', 'Local port', PORTS.siri, port),
    wa.on('on', 'WhatsApp', { fallback: true }), wa.pick('model', 'Model that answers', { choices: MODELS, fallback: 'sonnet' }), wa.count('checkMinutes', 'Minutes between checks', 5), wa.text('wahaUrl', 'Bridge address', { fallback: 'http://127.0.0.1:3198', shape: /^https?:\/\/[^\s/]+\S*$/, why: 'is a web address that starts with http' }), wa.count('hookPort', 'Local port', 3199, port),
    github.text('login', 'Your GitHub username'), github.list('accounts', 'Accounts Kage acts on', { hint: 'One a line. Empty means only yours.' }), github.count('perHour', 'Events answered an hour', 20), github.count('port', 'Local port', PORTS.github, port),
    browser.list('block', 'Sites Kage never reads', { hint: 'One a line, like bank.example.com. Covers their subdomains too.' }), browser.count('port', 'Local port', PORTS.browser, port),
    secret('jev', 'jevKey', 'TypeSafe API key'),
    made('meeting', 'meetingToken', 'Transcript token', 'Your note taker sends it with each transcript.'), meeting.count('perHour', 'Transcripts an hour', 10), meeting.count('port', 'Local port', PORTS.meeting, port),
  ]
}

function workOptions(): OptionSpec[] {
  const work = at('work', 'harness'), jobs = at('jobs', 'harness'), kagelets = at('kagelets', 'kagelets'), away = at('away', 'afk'), privacy = at('privacy', ''), limits = at('limits', '')
  const cap = { min: 0, hint: 'In dollars. Empty means no limit.' }
  return [
    work.count('maxSessions', 'Chats that work at once', 4, { max: 50 }), work.count('idleMinutes', 'Minutes before a quiet chat closes', 30), work.text('cwd', 'Folder work starts in', { hint: 'Empty means your home folder.' }), work.pick('sandbox', 'Keep shell work walled in', { choices: ['teammates', 'true', 'false'], fallback: 'teammates', hint: 'Whose shell work cannot read your keys or change Kage.' }),
    work.on('leanSessions', 'Lighter chats for other people', { fallback: true, hint: 'Skips your own Claude Code setup in chats you did not start.' }), work.count('rotateTokens', 'Tokens before a fresh session', 200000, { max: 1_000_000, min: 20_000 }),
    jobs.text('jobModel', 'Model for scheduled work', { choices: MODELS, hint: 'Empty uses the usual model.' }), jobs.count('jobCatchUpHours', 'Hours a missed run can still start', 12, { min: 0 }), jobs.on('jobLaneDefault', 'Run schedules apart from their chat', { fallback: true, hint: 'Cheaper, because a run does not read the chat again.' }), jobs.count('jobFreshEvery', 'Runs before a fresh start', 20, { min: 0 }),
    kagelets.count('max', 'Kagelets at most', 10), kagelets.count('needsPerDay', 'Questions one may ask a day', 5, { min: 0 }), kagelets.count('incidentsPerHour', 'Failure messages an hour', 5), kagelets.count('turnStallMinutes', 'Minutes before a stuck run ends', 20),
    { ...limits.count('jobs.dailyUsd', 'Scheduled work, a day', 0, cap), fallback: undefined }, { ...limits.count('kagelets.dailyUsd', 'One kagelet, a day', 0, cap), fallback: undefined }, { ...limits.count('kagelets.totalDailyUsd', 'All kagelets, a day', 0, cap), fallback: undefined },
    away.on('on', 'Stand in when I step away', { fallback: true, hint: 'Tell Kage you are leaving, and it answers simple things for you.' }), away.pick('model', 'Model that stands in', { choices: MODELS, fallback: 'sonnet' }),
    privacy.on('telemetry.on', 'Send usage counts', { fallback: true, hint: 'Counts and error codes only, never your words.' }), privacy.on('report.enabled', 'Offer to report Kage bugs', { fallback: true }), privacy.list('report.redact', 'Words to take out of bug reports', { hint: 'One a line.' }),
    privacy.on('askOtherAgents', 'Ask other people\'s agents', { fallback: true, hint: 'Only agents you listed.' }), privacy.on('autoUpdate', 'Update by itself', { fallback: true }),
    secret('claude', 'claudeToken', 'Kage\'s own Claude token', { starts: 'sk-ant-oat', hint: 'So its use shows apart from yours.' }),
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
