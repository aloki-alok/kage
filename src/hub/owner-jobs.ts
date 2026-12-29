import { z } from 'zod'
import { filesFolderName } from '../core/conversations.ts'
import { dueSchedules, type Schedule } from '../core/cron.ts'
import type { JobState } from '../core/tripwire.ts'
import { archivedLine, hasKagelet, kageletsDir, pauseKagelet } from '../runtime/kagelets/files.ts'
import { jobFromSpec, jobSetLine } from '../runtime/job-spec.ts'
import type { TuneArg } from '../runtime/probe-jobs.ts'
import type { NewJob } from '../runtime/schedule-edits.ts'
import type { Store } from '../runtime/store.ts'

const words = z.array(z.string())
const probe = z.object({ command: z.string(), ignore: words.optional(), reads: words.optional(), writes: words.optional() }).strict()
const spec = z.object({
  cron: z.string().optional(), prompt: z.string(), recurring: z.boolean().optional(), lane: z.boolean().optional(), model: z.string().optional(), needs: words.optional(),
  probe: probe.optional(), on_channel: z.object({ channel: z.string(), match: z.string().optional(), bots: z.boolean().optional() }).strict().optional(), hook: z.boolean().optional(), until: z.string().optional(),
}).strict()
const ask = z.discriminatedUnion('action', [
  z.object({ action: z.literal('add'), key: z.string(), spec }),
  z.object({ action: z.enum(['rm', 'pause', 'resume', 'run']), id: z.string() }),
  z.object({ action: z.enum(['pause-all', 'resume-all']) }),
  z.object({ action: z.literal('tune'), id: z.string(), change: probe.partial().extend({ cron: z.string().optional(), needs: words.optional() }).strict() }),
])

type Deps = {
  store: Store; dir: string
  jobs: { add(key: string, j: NewJob, now: number): string | undefined; remove(key: string, id: string): void; restore(s: Schedule): void; hookUrl(id: string): string | undefined; runNow?(id: string, now: number): string | undefined; waiting?(id: string): boolean }
  tune: (key: string, id: string, t: TuneArg, now: number) => string | undefined
  unpaused?: (s: Schedule) => void
}
type Paused = Record<string, { job: Schedule; state: JobState; at: number; byPauseAll?: true }>
type Answer = { text: string } | { refused: string }

const paused = (d: Deps) => (d.store.load('paused-jobs') ?? {}) as Paused
const find = (d: Deps, id: string) => d.store.schedules().find(s => s.id === id)

const queued = (id: string) => `job ${id} already fired and waits for a session: stop its thread to drop it`

const kageletOf = (id: string) => /^kagelet-(.+)$/.exec(id)?.[1]
const heldKagelets = (d: Deps) => (d.store.load('paused-kagelets') ?? []) as string[]

function setKagelet(d: Deps, name: string, on: boolean, byPauseAll = false): Answer {
  const dir = kageletsDir(d.dir), closed = on && archivedLine(dir, name), known = hasKagelet(dir, name)
  const text = pauseKagelet(dir, name, !on), s = find(d, `kagelet-${name}`)
  const { [`kagelet-${name}`]: _, ...rest } = paused(d)
  d.store.save('paused-jobs', rest)
  d.store.save('paused-kagelets', [...heldKagelets(d).filter(n => n !== name), ...byPauseAll ? [name] : []])
  if (!on && s) d.jobs.remove(s.key, s.id)
  return closed || !known ? { refused: text } : { text }
}

function pause(d: Deps, id: string, byPauseAll = false): Answer {
  const name = kageletOf(id)
  if (name) return setKagelet(d, name, false, byPauseAll)
  const s = find(d, id)
  if (!s) return { refused: `no job ${id} runs: kage schedule list shows them` }
  if (d.jobs.waiting?.(id)) return { refused: queued(id) }
  const twin = d.store.schedules().find(t => d.store.jobState(t.id).shadow?.of === id)
  if (twin) return { refused: `twin ${twin.id} shadows it: remove the twin first, or pause the twin instead` }
  d.store.save('paused-jobs', { ...paused(d), [id]: { job: s, state: d.store.jobState(id), at: Date.now(), ...byPauseAll && { byPauseAll: true as const } } })
  d.jobs.remove(s.key, id)
  return { text: `Paused ${id}. It keeps its state, and kage schedule resume ${id} brings it back.` }
}

function resume(d: Deps, id: string): Answer {
  const name = kageletOf(id)
  if (name) return setKagelet(d, name, true)
  const { [id]: p, ...rest } = paused(d)
  if (!p) return { refused: `no paused job ${id}` }
  const now = Date.now()
  d.store.save('paused-jobs', rest)
  if (p.job.ends && now >= p.job.ends) return { text: `Removed ${id}: its end day passed while it was paused.` }
  if (!p.job.recurring && dueSchedules([p.job], now).fire.length) return { text: `Removed ${id}: its time passed while it was paused.` }
  d.jobs.restore(p.job.recurring ? { ...p.job, lastFired: now } : { ...p.job, created: now })
  const { dead, review: _review, ...state } = p.state
  if (dead) { delete state.refused; d.unpaused?.(p.job) }
  const runs = state.runs
  d.store.setJobState(id, runs?.badSince ? { ...state, runs: { ...runs, badSince: runs.badSince + now - p.at } } : state)
  return { text: `Resumed ${id}.` }
}

function rm(d: Deps, id: string): Answer {
  const name = kageletOf(id)
  if (name) return { refused: `${name} is a kagelet, and its file would bring it back: run kage kagelet archive ${name}` }
  const { [id]: p, ...rest } = paused(d)
  if (p) {
    d.store.save('paused-jobs', rest)
    if (p.state.dead) d.unpaused?.(p.job)
    return { text: `Removed ${id}.` }
  }
  const s = find(d, id)
  if (!s) return { refused: `no job ${id}` }
  if (d.jobs.waiting?.(id)) return { refused: queued(id) }
  d.jobs.remove(s.key, id)
  return { text: `Removed ${id}.` }
}

function runJob(d: Deps, id: string): Answer {
  if (paused(d)[id]) return { refused: `no job ${id} runs: resume it first` }
  const no = d.jobs.runNow?.(id, Date.now())
  return no ? { refused: no } : { text: `Running ${id} now.` }
}

function pauseAll(d: Deps): Answer {
  const jobs = d.store.schedules()
  if (!jobs.length) return { text: 'No job runs, so nothing was paused.' }
  const isTwin = (id: string) => d.store.jobState(id).shadow !== undefined
  const answers = [...jobs.filter(s => isTwin(s.id)), ...jobs.filter(s => !isTwin(s.id))].map(s => pause(d, s.id, true))
  const done = answers.filter(a => 'text' in a).length
  const refused = answers.flatMap(a => 'refused' in a ? [`Not paused: ${a.refused}.`] : [])
  return { text: [`Paused ${done} job${done === 1 ? '' : 's'}. They keep their state, and kage schedule resume-all brings them back.`, ...refused].join(' ') }
}

function resumeAll(d: Deps): Answer {
  const ids = [...Object.entries(paused(d)).filter(([, p]) => p.byPauseAll).map(([id]) => id), ...heldKagelets(d).map(n => `kagelet-${n}`)]
  if (!ids.length) return { text: 'No job was paused by pause-all, so nothing was resumed.' }
  const answers = ids.map(id => resume(d, id))
  const gone = answers.flatMap(r => 'refused' in r ? [`Not resumed: ${r.refused}`] : r.text.startsWith('Removed') ? [r.text] : [])
  const back = ids.length - gone.length
  return { text: [`Resumed ${back} job${back === 1 ? '' : 's'}.`, ...gone].join(' ') }
}

export function ownerJobs(d: Deps) {
  const folderOf = (key: string) => {
    const c = d.store.conversation(key)?.conversation
    return `${d.dir}/files/${c ? filesFolderName(c.chat, c.thread ?? '') : '<this thread>'}`
  }
  function add(key: string, s: z.infer<typeof spec>): Answer {
    const built = jobFromSpec(s, d.jobs.hookUrl, folderOf(key))
    if (typeof built === 'string') return { refused: built }
    const no = d.jobs.add(key, { ...built.job, byOwner: true }, Date.now())
    return no ? { refused: no } : { text: jobSetLine(built.job, built.token, d.jobs.hookUrl) }
  }
  return (m: unknown): Answer => {
    const r = ask.safeParse(m)
    if (!r.success) return { refused: `bad job request: ${r.error.issues.map(i => `${i.path.join('.') || 'action'} ${i.message}`).join(', ')}` }
    const a = r.data
    if (a.action === 'add') return add(a.key, a.spec)
    if (!('id' in a)) return a.action === 'pause-all' ? pauseAll(d) : resumeAll(d)
    if (a.action !== 'tune') return { pause, resume, rm, run: runJob }[a.action](d, a.id)
    const s = find(d, a.id)
    if (!s) return { refused: `no job ${a.id} runs${paused(d)[a.id] ? ': resume it first' : ''}` }
    const no = d.tune(s.key, a.id, a.change, Date.now())
    return no ? { refused: no } : { text: `Tuned ${a.id}.` }
  }
}
