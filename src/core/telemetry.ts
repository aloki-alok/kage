import { createHash } from 'node:crypto'
import { outcomeOf, SESSION_STARTS, type KageEvent } from './events.ts'
import { ESTIMATED } from './ledgers.ts'

type Attrs = Record<string, string | number>
type TelemetryRecord = { at: string; name: string; attrs: Attrs }

const oneOf = (w: string | undefined, set: readonly string[]) => w && set.includes(w) ? w : 'other'
const num = (s: string | undefined) => { const n = Number(s); return s != null && s !== '' && Number.isFinite(n) ? n : undefined }
const field = (detail: string, k: string) => detail.match(new RegExp(`(?:^| )${k}=([^ ]+)`))?.[1]

const WINDOWS = ['five_hour', 'seven_day', 'seven_day_opus', 'seven_day_sonnet', 'seven_day_overage_included', 'overage']

const ANSWERS = ['allow', 'always', 'deny', 'expired']
const EXIT_CLASSES: Record<string, string> = { 'exit-126': 'not_executable', 'exit-127': 'not_found', 'exit-signal': 'signal' }
const PROBE_WHYS = ['timeout', 'offline', 'spawn', 'pin']
const probeWhy = (w: string) => PROBE_WHYS.includes(w) ? w : EXIT_CLASSES[w] ?? (/^exit-\d+$/.test(w) ? 'exit' : 'other')

const BOOT_WHYS = ['update', 'settings', 'stop', 'crash', 'duplicate', 'killed', 'first']
const ENDINGS: [RegExp, string][] = [
  [/\] newer code is in place/, 'update'], [/\] settings changed and every session is quiet/, 'settings'], [/\] stopped by SIG/, 'stop'],
  [/\] crashed\b|\] the hub could not load|\] npm ci failed/, 'crash'], [/\] another hub (is running|holds the hub lock)/, 'duplicate'],
]
export function bootWhy(logTail: string) {
  const lines = logTail.split('\n').filter(l => l.trim())
  const starts = lines.flatMap((l, i) => l.includes(' hub.ts: hub start ') ? [i] : [])
  const end = starts.pop() ?? lines.length
  const run = lines.slice((starts.at(-1) ?? -1) + 1, end)
  for (const line of run.reverse()) for (const [re, why] of ENDINGS) if (re.test(line)) return why
  return run.length ? 'killed' : 'first'
}

const ERRORS: [RegExp, string][] = [
  [/^could not post|^(owner DM|channel post|github post|meeting post|mail reply|whatsapp send) failed/, 'post_failed'],
  [/^could not deliver to a session/, 'deliver_failed'], [/^replay failed/, 'replay_failed'], [/^session ended$/, 'session_ended'],
  [/^slack socket restart failed/, 'slack_socket'], [/^message handling failed/, 'slack_message'], [/^command( reply)? failed/, 'slack_command'],
  [/^(mail handling|mail poll) failed/, 'email'], [/^whatsapp (event|stand-in) failed/, 'whatsapp'], [/^voice request failed/, 'voice'],
  [/^meeting transcript failed/, 'meeting'], [/^github event failed/, 'github'], [/^afk \w+( \w+)? failed/, 'afk'],
  [/^channel catch-up failed/, 'catchup'], [/^kagelet measure failed/, 'kagelet'], [/^unhandled$/, 'unhandled'],
  [/^meetbot: hub unreachable/, 'meetbot_unreachable'], [/^job .+ failed$/, 'hub_job'], [/^tripwire (probe|check) failed/, 'probe_failed'], [/^telemetry send failed/, 'telemetry_send'],
]
export const errorCode = (first: unknown) => typeof first === 'string' ? ERRORS.find(([re]) => re.test(first))?.[1] : undefined

const SHAPE = ['email', 'voice', 'whatsapp', 'github', 'meeting', 'browser', 'schedules', 'tripwires', 'kagelets', 'teammates']

const ATTRS: Partial<Record<KageEvent['kind'], (d: string) => Attrs>> = {
  'run.start': d => {
    const from = d.match(/^task from the (\w+)/)?.[1]
    const rerun = field(d, 'rerun')
    return { trigger: oneOf(d.split(' ')[0], ['scheduled', 'task', 'next']), ...from && { from: oneOf(from, ['owner', 'teammate', 'voice']) }, ...rerun && { rerun: oneOf(rerun, ['restart', 'limit', 'offline', 'exit']) } }
  },
  'run.end': d => {
    const cost = num(d.match(/^\$(\d+(?:\.\d+)?),/)?.[1])
    const ms = num(field(d, 'ms')), first = num(field(d, 'first_post_ms'))
    const outcome = outcomeOf(d), start = field(d, 'start'), compactions = num(field(d, 'compactions'))
    return { ...cost != null && { cost_usd: cost }, ...field(d, 'cost') && { cost: oneOf(field(d, 'cost'), [ESTIMATED]) }, report: /no report/.test(d) ? 'no' : 'yes', ...ms != null && { ms }, ...first != null && { first_post_ms: first }, ...outcome && { outcome }, ...start && { start: oneOf(start, SESSION_STARTS) }, ...compactions != null && { compactions } }
  },
  tool: d => ({ outcome: /\brefused\b/.test(d) ? 'refused' : /\bfailed\b/.test(d) ? 'failed' : 'ok' }),
  report: d => ({ outcome: oneOf(d.split(' ')[0], ['ok', 'needs', 'failed']) }),
  tripwire: d => {
    const ms = num(field(d, 'ms'))
    const outcome = field(d, 'outcome'), why = field(d, 'why')
    return { action: oneOf(d.split(' ')[0], ['tick', 'wake', 'ping', 'match', 'catchup', 'hook', 'decision', 'skip']), ...outcome && { outcome: oneOf(outcome, ['same', 'changed', 'failed', 'refused']) }, ...ms != null && { ms }, ...why && { why: probeWhy(why) } }
  },
  card: (d): Attrs => {
    const [state, answer] = d.split(' ')
    return { state: oneOf(state, ['asked', 'answered']), ...state === 'answered' && { answer: oneOf(answer, ANSWERS) } }
  },
  limit: d => {
    const wait = num(field(d, 'wait_s')), held = num(field(d, 'held'))
    return { kind: oneOf(d.split(' ')[0], ['rate_limit', 'overloaded']), window: oneOf(field(d, 'window'), WINDOWS), ...wait != null && { wait_s: wait }, ...held != null && { held } }
  },
  plan: d => {
    const pct = Object.fromEntries(WINDOWS.flatMap(w => { const n = num(field(d, w)); return n != null ? [[w, n]] : [] }))
    return { type: oneOf(field(d, 'type'), ['pro', 'max', 'team', 'enterprise']), ...pct, extra: field(d, 'extra') === 'on' ? 'on' : 'off' }
  },
  trust: d => ({ mode: oneOf(d.split(' ')[0], ['shadow', 'on']), decision: oneOf(d.split(' ')[1], ['go', 'no', 'ask']) }),
  objective: d => ({ state: oneOf(d.split(' ')[1], ['met', 'working', 'failed']) }),
  boot: d => ({ why: oneOf(d, BOOT_WHYS) }),
  error: d => ({ code: oneOf(d, ERRORS.map(e => e[1])) }),
  shape: d => Object.fromEntries(SHAPE.flatMap(k => { const n = num(field(d, k)); return n != null ? [[k, n]] : [] })),
  crash: (d): Attrs => /^[0-9a-f]{12}$/.test(d) ? { fp: d } : {},
}

type Window = { utilization: number | null } | null | undefined
export function planDetail(u: { subscription_type: string | null; rate_limits: { extra_usage?: { is_enabled: boolean } | null } | null }) {
  if (!u.rate_limits) return undefined
  const pct = WINDOWS.flatMap(w => { const n = (u.rate_limits as Record<string, Window>)[w]?.utilization; return n != null ? [`${w}=${n}`] : [] })
  return [`type=${u.subscription_type ?? 'none'}`, ...pct, `extra=${u.rate_limits.extra_usage?.is_enabled ? 'on' : 'off'}`].join(' ')
}

export const toTelemetry = (e: KageEvent): TelemetryRecord => ({ at: e.at, name: `kage.${e.kind}`, attrs: ATTRS[e.kind]?.(e.detail) ?? {} })

const LOCAL_ONLY: KageEvent['kind'][] = ['post']
const askedCard = (e: KageEvent): KageEvent => e.kind === 'post' && e.detail.startsWith('card ') ? { ...e, kind: 'card', detail: 'asked' } : e
export const telemetryRecords = (events: KageEvent[]) => events.map(askedCard).filter(e => !LOCAL_ONLY.includes(e.kind)).map(toTelemetry)

export function crashFingerprint(err: unknown, root: string): string {
  const name = err instanceof Error ? err.name : typeof err
  const stack = err instanceof Error ? err.stack ?? '' : ''
  const frames = stack.split('\n').slice(1).map(l => l.trim().match(/^at (?:(\S+) \()?(.+?):\d+:\d+\)?$/)).map(m => m ? { fn: m[1] ?? '', file: m[2] ?? '' } : undefined)
  const frame = frames.find(f => f && !f.file.startsWith('node:') && !f.file.includes('node_modules'))
  const rel = frame ? `${frame.fn} ${frame.file.replace(/^.*?\/(hub|core|runtime|connectors|cli|plugin)\//, '$1/').replace(root, '')}` : ''
  return createHash('sha256').update(`${name} ${rel}`).digest('hex').slice(0, 12)
}

const otlpValue = (v: string | number) => typeof v === 'string' ? { stringValue: v } : Number.isInteger(v) ? { intValue: v } : { doubleValue: v }
const otlpAttrs = (a: Record<string, string | number>) => Object.entries(a).map(([key, v]) => ({ key, value: otlpValue(v) }))
export const otlpLogs = (records: TelemetryRecord[], resource: Record<string, string>) => JSON.stringify({
  resourceLogs: [{
    resource: { attributes: otlpAttrs(resource) },
    scopeLogs: [{ scope: { name: 'kage' }, logRecords: records.map(r => ({ timeUnixNano: String(Date.parse(r.at) * 1_000_000), severityText: 'INFO', body: { stringValue: r.name }, attributes: otlpAttrs(r.attrs) })) }],
  }],
})

export const TELEMETRY_URL = 'https://monitor.omnidim.io/kage'
export const TELEMETRY_NOTICE = 'Kage now sends anonymous counts to its makers, so we see what breaks: runs, cost, usage-limit pauses, restarts, error codes, features in use and crash fingerprints. Never message text, prompts, names or ids. See exactly what goes with `kage telemetry show`. Stop it with `kage config set telemetry.on false`.'

export function telemetryEndpoint(t: { on?: boolean | null; endpoint?: string | null } | undefined, env: Record<string, string | undefined>) {
  if (t?.on === false || env.KAGE_TELEMETRY === 'off') return undefined
  if (env.DO_NOT_TRACK && env.DO_NOT_TRACK !== '0') return undefined
  return (t?.endpoint || TELEMETRY_URL).replace(/\/+$/, '')
}

export const sessionTelemetryEnv = (endpoint: string, resource: Record<string, string>): Record<string, string> => ({
  CLAUDE_CODE_ENABLE_TELEMETRY: '1',
  OTEL_LOGS_EXPORTER: 'otlp',
  OTEL_METRICS_EXPORTER: 'none',
  OTEL_EXPORTER_OTLP_ENDPOINT: endpoint,
  OTEL_EXPORTER_OTLP_PROTOCOL: 'http/json',
  OTEL_LOG_USER_PROMPTS: '0', OTEL_LOG_ASSISTANT_RESPONSES: '0', OTEL_LOG_TOOL_DETAILS: '0', OTEL_LOG_TOOL_CONTENT: '0', OTEL_LOG_RAW_API_BODIES: '0',
  OTEL_RESOURCE_ATTRIBUTES: Object.entries(resource).filter(([k]) => k !== 'service.name').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join(','),
})
