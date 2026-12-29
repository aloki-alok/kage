import { REPLY, type Schedule } from '../core/cron.ts'
import { shareable } from '../core/job-needs.ts'
import { refusalOf } from './probes.ts'
import type { Store } from './store.ts'

const DEAD_AFTER_MS = 3_600_000

type Deps = {
  store: Pick<Store, 'schedules' | 'jobState' | 'setJobState'>
  patternMax: number
  probes: boolean
  lacks: (s: Schedule) => string[]
  owner: (text: string) => unknown
  pause: (id: string) => boolean
  waiting: (s: Schedule, what: string, why?: string) => void
  review: { look: (s: Schedule, now: number, since: number) => 'wait' | { why: string; again: boolean } | undefined; asked: (s: Schedule, now: number) => void; settled: (s: Schedule) => void; line: (s: Schedule, why: string) => string }
}

export function retirable(store: Pick<Store, 'schedules' | 'jobState'>, s: Schedule): boolean {
  if (!s.recurring || s.appReply || s.cron === REPLY || s.id.startsWith('kagelet-')) return false
  return !store.jobState(s.id).shadow && !store.schedules().some(t => store.jobState(t.id).shadow?.of === s.id)
}

const quoted = (command: string) => `'${command.replaceAll("'", `'\\''`)}'`

function refusedText(d: Deps, s: Schedule): string | undefined {
  if (!d.probes || s.trigger?.kind !== 'probe' || !d.store.jobState(s.id).refused) return
  const why = refusalOf(s.trigger.probe, d.patternMax)
  if (!why) return
  const tune = `kage schedule tune ${s.id}`
  const fix = why.startsWith('ignore ') ? `Then give it ignore patterns that pass: \`${tune} --ignore '<pattern>'\``
    : `Then check the script, and approve it as it is now: \`${tune} --probe ${quoted(s.trigger.probe.command)}\``
  return `Job ${s.id} is paused: its probe is refused, ${why}. To bring it back, run \`kage schedule resume ${s.id}\`. ${fix}`
}

function toollessText(d: Deps, s: Schedule): string | undefined {
  const tools = d.store.jobState(s.id).toldNeverRuns ? d.lacks(s) : []
  if (!tools.length) return
  const names = tools.join(', '), start = `Job ${s.id} is paused: its runs have a teammate's trust, which cannot use ${names}`
  return shareable(tools) ? `${start}. To bring it back, add ${names} to sharedTools, which opens ${tools.length === 1 ? 'it' : 'them'} to every teammate's task. Then run \`kage schedule resume ${s.id}\`.`
    : `${start}, and sharedTools cannot open ${tools.length === 1 ? 'it' : 'them'}. Read its prompt with \`kage schedule view ${s.id}\` and keep a copy. Then remove the job with \`kage schedule rm ${s.id}\`, and set it up again as a clock job from your own DM.`
}

async function step(d: Deps, s: Schedule, now: number) {
  const { dead, review: _review, ...state } = d.store.jobState(s.id)
  const what = refusedText(d, s) ?? toollessText(d, s)
  if (!what) { if (dead) { d.review.settled(s); d.store.setJobState(s.id, state) } return }
  if (dead && now - dead.since < DEAD_AFTER_MS) return
  const seen = dead && refusedText(d, s) ? d.review.look(s, now, dead.since) : undefined
  if (seen === 'wait') return
  if (seen) {
    if (!seen.again && !await d.owner(d.review.line(s, seen.why))) return
    d.waiting(s, what, seen.why)
    d.review.asked(s, now)
    return
  }
  d.store.setJobState(s.id, { ...state, dead: { since: now } })
  if (!dead || !await d.owner(what) || !d.store.schedules().some(x => x.id === s.id)) return
  d.waiting(s, what)
  d.pause(s.id)
}

export function pauseDeadJobs(d: Deps, now: number) {
  return Promise.all(d.store.schedules().map(async s => {
    const { dead, ...state } = d.store.jobState(s.id)
    if (!dead && !state.refused && !state.toldNeverRuns) return
    if (retirable(d.store, s)) await step(d, s, now)
    else if (dead) d.store.setJobState(s.id, state)
  }))
}
