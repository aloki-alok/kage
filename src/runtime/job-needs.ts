import { runTrust } from '../core/cron.ts'
import { connectorsBack, liveTools, needsChanges } from '../core/job-needs.ts'
import { NAMED_JOBS as NAMED, ownerLines } from '../core/messages.ts'
import type { Job } from './jobs.ts'
import { retirable } from './dead-jobs.ts'
import { log } from './log.ts'
import type { Store } from './store.ts'

const SURE_MS = 5 * 60_000

type Servers = Parameters<typeof liveTools>[0]
type StatusQuery = { initializationResult(): Promise<unknown>; mcpServerStatus(): Promise<Servers> }

export async function mcpStatus(q: StatusQuery, pollMs = 1000, tries = 35, graceMs = 30_000): Promise<Servers> {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('the MCP status did not come in time')), pollMs * tries + graceMs) })
  try { return await Promise.race([settled(q, pollMs, tries), late]) } finally { clearTimeout(timer) }
}

async function settled(q: StatusQuery, pollMs: number, tries: number): Promise<Servers> {
  await q.initializationResult()
  let servers = await q.mcpServerStatus()
  for (let i = 1; i < tries && liveTools(servers).pending.length; i++) {
    await new Promise(r => setTimeout(r, pollMs))
    servers = await q.mcpServerStatus()
  }
  return servers
}

export const sdkLook = (query: (a: { prompt: AsyncIterable<never>; options: object }) => StatusQuery, options: object) => async () => {
  const ac = new AbortController()
  const prompt = (async function* () { await new Promise(r => ac.signal.addEventListener('abort', r)) })() as AsyncIterable<never>
  try { return await mcpStatus(query({ prompt, options: { ...options, abortController: ac } })) } finally { ac.abort() }
}

export function needsWatch(o: {
  store: Pick<Store, 'schedules' | 'jobState' | 'setJobState' | 'trust'>
  placeOf: (key: string) => string
  notify: (text: string) => Promise<boolean>
  look?: () => Promise<Servers>
  minutes?: number
  probesOn: () => boolean
  shared?: () => readonly string[]
  asks?: { on: () => boolean; need: (connectors: string[], text: string) => Promise<boolean>; back: (connectors: string[]) => void }
  now?: () => number
}) {
  const now = o.now ?? Date.now
  let missedAt = new Map<string, number>()
  async function askSignIn(changes: ReturnType<typeof needsChanges>) {
    const seen = new Map(changes.map(c => [c.id, missedAt.get(c.id) ?? now()]))
    missedAt = seen
    const sure = changes.filter(c => now() - seen.get(c.id)! >= SURE_MS)
    if (!sure.length) return
    const connectors = [...new Set(sure.flatMap(c => c.signIn!))]
    if (!await o.asks!.need(connectors, ownerLines.signInAgain(connectors, sure.length))) return
    for (const c of sure) { save(c); missedAt.delete(c.id) }
  }
  const needing = () => o.store.schedules().filter(s => s.needs?.length)
  const check = async (servers: Servers) => {
    const live = liveTools(servers)
    const jobs = needing().map(s => ({ id: s.id, place: o.placeOf(s.key), needs: s.needs!, missing: o.store.jobState(s.id).missing, notedAt: o.store.jobState(s.id).notedAt, toldNeverRuns: o.store.jobState(s.id).toldNeverRuns, runs: runTrust(s, { ownerThread: o.store.trust(s.key) === true, probesOn: o.probesOn() }) }))
    const paused = (id: string) => o.store.schedules().some(s => s.id === id && retirable(o.store, s))
    const changes = needsChanges(jobs, live, now(), o.shared?.()).map(c => c.never && paused(c.id) ? { ...c, never: undefined, dm: undefined } : c)
    const dead = changes.flatMap(c => c.never ?? [])
    const listed = dead.length > 1 && await o.notify(ownerLines.jobsNeverRun(dead))
    const asking = o.asks?.on() ? changes.filter(c => c.signIn) : []
    if (o.asks?.on()) { o.asks.back(connectorsBack(live, jobs.flatMap(j => j.needs))); await askSignIn(asking) }
    for (const c of changes) {
      if (asking.includes(c)) continue
      if (c.never && dead.length > 1 ? !listed || !dead.slice(0, NAMED).includes(c.never) : c.dm && !(await o.notify(c.dm))) continue
      save(c)
    }
  }
  const save = (c: ReturnType<typeof needsChanges>[number]) => {
    const { missing: _m, toldNeverRuns: _t, ...rest } = o.store.jobState(c.id)
    o.store.setJobState(c.id, { ...rest, ...(c.missing.length && { missing: c.missing }), ...(c.notedAt && { notedAt: c.notedAt }), ...(c.toldNeverRuns && { toldNeverRuns: c.toldNeverRuns }) })
  }
  let queue = Promise.resolve()
  const seen = (servers: Servers) => (queue = queue.then(() => check(servers)).catch(e => log('job tools check failed', e)))
  const look = o.look
  return {
    seen,
    watching: () => needing().length > 0,
    jobs: look ? [{ name: 'job tools', every: (o.minutes || 10) * 60_000, run: async () => { if (needing().length) await seen(await look()) } }] as Job[] : [],
  }
}
