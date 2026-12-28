import { runTrust, type RunTrust, type Schedule } from './cron.ts'
import { mcpToolRefusal, OWN_TOOLS, ownerOnlyTool, privateToolRefusal, slackSendRefusal } from './guards.ts'
import { ownerLines, type DeadJob } from './messages.ts'

type ServerStatus = { name: string; status: string; tools?: { name: string }[] }
type NeedsJob = { id: string; place: string; needs: string[]; missing?: string[]; runs?: RunTrust; notedAt?: number; toldNeverRuns?: true }
type NeedsChange = { id: string; missing: string[]; dm?: string; notedAt?: number; toldNeverRuns?: true; never?: DeadJob; signIn?: string[] }

const COOLDOWN_MS = 6 * 3600_000
type Live = { tools: Set<string>; pending: string[] }

const mcpName = (s: string) => {
  const r = s.replace(/[^a-zA-Z0-9_-]/g, '_')
  return s.startsWith('claude.ai ') ? r.replace(/_+/g, '_').replace(/^_|_$/g, '') : r
}

export function liveTools(servers: ServerStatus[]): Live {
  return {
    tools: new Set(servers.filter(s => s.status === 'connected').flatMap(s => (s.tools ?? []).map(t => `mcp__${mcpName(s.name)}__${mcpName(t.name)}`))),
    pending: servers.filter(s => s.status === 'pending').map(s => `mcp__${mcpName(s.name)}__`),
  }
}

const own = (t: string) => OWN_TOOLS.test(t)
const teammateHas = (t: string, shared: readonly string[] = []) => own(t) ? !ownerOnlyTool(t)
  : t.startsWith('mcp__') && !mcpToolRefusal(t, 'teammate', shared) && !privateToolRefusal(t, 'teammate')
export const shareable = (tools: string[]) => tools.every(t => !own(t) && !slackSendRefusal(t) && teammateHas(t, [t]))

export const wakeLacks = (needs: string[] | undefined, shared?: readonly string[]) => (needs ?? []).filter(t => !teammateHas(t, shared))

function deadTools(needs: string[] | undefined, shared: readonly string[] | undefined): string[] {
  const outside = wakeLacks(needs)
  return outside.every(t => !teammateHas(t, shared)) ? outside : []
}

export function needsChanges(jobs: NeedsJob[], live: Live, now = Date.now(), shared: readonly string[] = []): NeedsChange[] {
  return jobs.flatMap((j): NeedsChange[] => {
    const owner = (j.runs ?? 'owner') === 'owner', ignored = owner ? own : (t: string) => teammateHas(t)
    const has = (t: string) => owner || teammateHas(t, shared)
    const stored = j.missing ?? [], was = stored.filter(t => !ignored(t)), unknown = (t: string) => live.pending.some(p => t.startsWith(p))
    const missing = j.needs.filter(t => !ignored(t) && (!has(t) || (unknown(t) ? was.includes(t) : !live.tools.has(t))))
    const dead = !owner && deadTools(j.needs, shared).length > 0
    if (dead === !!j.toldNeverRuns && missing.length === stored.length && missing.every(t => stored.includes(t))) return []
    if (dead) {
      const never = { job: j.id, place: j.place, tools: missing, wake: j.runs === 'wake', share: shareable(missing) }
      return [{ id: j.id, missing, toldNeverRuns: true, ...!j.toldNeverRuns && { never, dm: ownerLines.jobNeverRuns(never.job, never.place, never.tools, never.wake, never.share) } }]
    }
    const fresh = missing.some(t => !was.includes(t)) && now - (j.notedAt ?? 0) >= COOLDOWN_MS
    const lacks = missing.filter(t => !has(t))
    const dm = !fresh ? undefined : lacks.length ? ownerLines.jobStepBlocked(j.id, j.place, lacks, j.runs === 'wake', shareable(lacks))
      : `Job ${j.id} in ${j.place} needs ${missing.join(', ')}, and Kage's sessions do not have it now, so its runs cannot do that step. The connector likely needs you to sign in again (claude.ai, Settings, Connectors).`
    return [{ id: j.id, missing, ...dm && { dm, notedAt: now, ...!lacks.length && { signIn: connectorsOf(missing) } } }]
  })
}

const connectorsOf = (tools: string[]) => [...new Set(tools.map(t => t.split('__')[1] ?? t).map(n => n.replace(/^claude_ai_/, '').replaceAll('_', ' ')))]
export function connectorsBack(live: Live, needs: string[]): string[] {
  const gone = connectorsOf(needs.filter(t => !live.tools.has(t)))
  return connectorsOf([...live.tools]).filter(c => !gone.includes(c))
}

export function toolless(needs: string[] | undefined, missing: string[] | undefined): string[] {
  const outside = (needs ?? []).filter(t => !teammateHas(t))
  return outside.length && outside.every(t => missing?.includes(t)) ? outside : []
}

type Trust = { ownerThread: boolean; probesOn: boolean; shared?: readonly string[] }

export function neverRunsRefusal(job: Schedule, o: Trust): string | undefined {
  const tools = runTrust(job, o) === 'owner' ? [] : deadTools(job.needs, o.shared)
  if (!tools.length) return undefined
  const names = tools.join(', ')
  return `this job would never run: it needs ${names}, but its runs would get a teammate's trust, which cannot use ${names}. ${shareable(tools) ? `The owner can add ${names} to sharedTools. Or leave` : 'Leave'} needs out if the runs can do without them, or set it up as a clock job from the owner's own DM with Kage`
}

export function twinLacks(old: Schedule, twin: Schedule, o: Trust): string[] {
  if (runTrust(old, o) !== 'owner' || runTrust(twin, o) === 'owner') return []
  return wakeLacks(old.needs, o.shared)
}
