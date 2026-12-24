import { runTrust, type RunTrust, type Schedule } from './cron.ts'
import { OWN_TOOLS, ownerOnlyTool } from './guards.ts'
import { ownerLines } from './messages.ts'

type ServerStatus = { name: string; status: string; tools?: { name: string }[] }
type NeedsJob = { id: string; place: string; needs: string[]; missing?: string[]; runs?: RunTrust; notedAt?: number; toldNeverRuns?: true }
type NeedsChange = { id: string; missing: string[]; dm?: string; notedAt?: number; toldNeverRuns?: true }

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
const teammateHas = (t: string) => own(t) && !ownerOnlyTool(t)

export function needsChanges(jobs: NeedsJob[], live: Live, now = Date.now()): NeedsChange[] {
  return jobs.flatMap((j): NeedsChange[] => {
    const owner = (j.runs ?? 'owner') === 'owner', ignored = owner ? own : teammateHas
    const stored = j.missing ?? [], was = stored.filter(t => !ignored(t)), unknown = (t: string) => owner && live.pending.some(p => t.startsWith(p))
    const missing = j.needs.filter(t => !ignored(t) && (unknown(t) ? was.includes(t) : !owner || !live.tools.has(t)))
    const dead = !owner && missing.length > 0
    if (dead === !!j.toldNeverRuns && missing.length === stored.length && missing.every(t => stored.includes(t))) return []
    if (dead) return [{ id: j.id, missing, toldNeverRuns: true as const, ...!j.toldNeverRuns && { dm: ownerLines.jobNeverRuns(j.id, j.place, missing, j.runs === 'wake') } }]
    const fresh = missing.some(t => !was.includes(t)) && now - (j.notedAt ?? 0) >= COOLDOWN_MS
    const dm = fresh ? `Job ${j.id} in ${j.place} needs ${missing.join(', ')}, and Kage's sessions do not have it now, so its runs cannot do that step. The connector likely needs you to sign in again (claude.ai, Settings, Connectors).` : undefined
    return [{ id: j.id, missing, ...dm && { dm, notedAt: now } }]
  })
}

export function toolless(needs: string[] | undefined, missing: string[] | undefined): string[] {
  const outside = (needs ?? []).filter(t => !teammateHas(t))
  return outside.length && outside.every(t => missing?.includes(t)) ? outside : []
}

export const wakeLacks = (needs: string[] | undefined) => (needs ?? []).filter(t => !teammateHas(t))

export function neverRunsRefusal(job: Schedule, o: { ownerThread: boolean; probesOn: boolean }): string | undefined {
  const lacks = runTrust(job, o) === 'owner' ? [] : wakeLacks(job.needs)
  return lacks.length ? `this job would never run: it needs ${lacks.join(', ')}, but its runs would get a teammate's trust, which loads none of your MCP tools. Leave needs out if the runs can do without them, or set it up as a clock job from the owner's own DM with Kage` : undefined
}

export function twinLacks(old: Schedule, twin: Schedule, o: { ownerThread: boolean; probesOn: boolean }): string[] {
  if (runTrust(old, o) !== 'owner' || runTrust(twin, o) === 'owner') return []
  return wakeLacks(old.needs)
}
