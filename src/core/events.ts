import { oneLine } from './text.ts'
export type EventKind = 'run.start' | 'run.end' | 'tool' | 'step' | 'handoff' | 'grant' | 'refusal' | 'revoke' | 'owner-note' | 'report' | 'cap-pause' | 'cost-flag' | 'config.live' | 'config.restart' | 'config.refused' | 'memory-proposal' | 'memory-decision' | 'day-summary' | 'triage' | 'tripwire' | 'objective' | 'crash' | 'limit' | 'plan' | 'boot' | 'error' | 'shape' | 'held' | 'people-ask' | 'doctor' | 'daily-note' | 'trust' | 'post' | 'card' | 'decide'
export type KageEvent = { at: string; kind: EventKind; who: string; trace: string; chain: string; detail: string; transcript: string }

export const EVENT_DAYS = 30

export const eventRow = (e: Omit<KageEvent, 'at' | 'chain' | 'transcript'> & Partial<Pick<KageEvent, 'chain' | 'transcript'>>): Omit<KageEvent, 'at'> =>
  ({ chain: '', transcript: '', ...e, detail: oneLine(e.detail).slice(0, 200) })

export const tripwireDetail = (action: string, f: Record<string, string | number>) => `${action} ${Object.entries(f).map(([k, v]) => `${k}=${v}`).join(' ')}`

export const TURN_OUTCOMES = ['ok', 'api_error', 'offline', 'usage_limit', 'compaction', 'refused', 'error', 'nothing_posted', 'cut'] as const
type Outcome = typeof TURN_OUTCOMES[number]
export const SESSION_STARTS = ['new', 'resumed', 'warm'] as const
export type TurnFacts = { outcome: Outcome; start: typeof SESSION_STARTS[number]; compactions: number }
type Ending = { failed: boolean; stopped?: boolean; refused?: boolean; limit?: string; apiError?: string; status?: number | null; terminal?: string; compactFailed?: boolean; unposted?: boolean }

const FULL_CONTEXT = ['rapid_refill_breaker', 'prompt_too_long']

function failure(f: Ending): Outcome {
  if (f.compactFailed || FULL_CONTEXT.includes(f.terminal ?? '')) return 'compaction'
  if (f.apiError === 'server_error' && !f.status) return 'offline'
  return f.apiError || f.status || f.terminal === 'api_error' ? 'api_error' : 'error'
}

export function turnOutcome(f: Ending): Outcome {
  if (f.stopped) return 'cut'
  if (f.refused) return 'refused'
  if (f.limit) return f.limit === 'rate_limit' ? 'usage_limit' : 'api_error'
  if (f.failed) return failure(f)
  return f.unposted ? 'nothing_posted' : 'ok'
}

export function outcomeOf(detail: string): Outcome | undefined {
  if (detail.startsWith('cut:')) return 'cut'
  const word = / outcome=(\S+)/.exec(detail)?.[1]
  return TURN_OUTCOMES.find(o => o === word)
}

export const whoOf = (key: string) => key.split('#side-kagelet-')[1] ?? key

export const handoffDetail = (to: string, kind: string, failed?: string) => `to ${to}, ${kind}: ${failed ? `failed, ${failed}` : 'ok'}`
type ChainView = { chain: string; steps: string[]; state: string }
export function chainViews(events: KageEvent[]): ChainView[] {
  const chains = new Map<string, ChainView & { ended: Set<string> }>()
  for (const e of [...events].sort((a, b) => a.at.localeCompare(b.at))) {
    if (!e.chain || (e.kind !== 'handoff' && e.kind !== 'run.end')) continue
    const c = chains.get(e.chain) ?? chains.set(e.chain, { chain: e.chain, steps: [e.who], state: '', ended: new Set() }).get(e.chain)!
    if (e.kind === 'run.end') { c.ended.add(e.who); continue }
    const to = /^to (\S+), \w+: (ok|failed, (.*))$/.exec(e.detail)
    if (to) c.steps.push(to[1]!)
    if (to && to[2] !== 'ok') c.state = `stopped before ${to[1]}: ${to[3]}`
    else if (e.detail.startsWith('stopped: ')) c.state = `stopped at ${e.who}: ${e.detail.slice(9)}`
  }
  return [...chains.values()].map(({ ended, ...c }) => ({ ...c, state: c.state || (ended.has(c.steps.at(-1)!) ? 'done' : 'running') }))
}
export const chainLine = (c: ChainView) => `${c.steps.join(' > ')}  ${c.state}`
