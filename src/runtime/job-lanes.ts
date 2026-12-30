import { jobCarry, jobRecord, type Post } from '../core/job-carry.ts'
import { isJobLane, jobLane } from '../core/conversations.ts'
import { quietDue } from '../core/thread-rotate.ts'
import type { Store } from './store.ts'
import { tailLines } from './transcript-tail.ts'

const CARRY_BYTES = 16_000_000, TAIL_BYTES = 1_000_000

type Lanes = {
  store: Store
  clock: () => number
  o: {
    ready: (key: string) => 'ready' | 'busy' | 'blocked'
    job: { end: (key: string) => void; freshEvery: () => number; quietTokens?: () => number; holds?: (key: string) => 'work' | 'card' | undefined; carryCount: () => number; carryChars: () => number; posted: () => string; project: string }
  }
}

const jobPostsOf = (store: Store) => (store.load('jobPosts') ?? {}) as Record<string, Post[]>

type Owed = { text: string; past?: string }
const owedOf = (store: Store) => (store.load('jobOwed') ?? {}) as Record<string, Owed | undefined>

function oweCarry(store: Store, lane: string, carry: Owed | undefined) {
  if (owedOf(store)[lane] !== carry) store.save('jobOwed', { ...owedOf(store), [lane]: carry })
}

export function planFresh({ o, store, clock }: Lanes, lane: string, job: string) {
  const every = o.job.freshEvery()
  const n = ((store.load('jobRuns') ?? {}) as Record<string, number>)[lane] ?? 0
  const old = store.sessions()[lane]
  const tail = (bytes: number) => old ? tailLines(`${o.job.project}/${old}.jsonl`, bytes) : []
  const holds = o.job.holds?.(lane)
  const quiet = () => holds !== 'card' && quietDue(tail(TAIL_BYTES), clock(), o.job.quietTokens?.() ?? 0)
  const reset = o.ready(lane) === 'ready' && holds !== 'work' && (every > 0 && n >= every || quiet())
  const last = jobRecord(reset ? tail(CARRY_BYTES) : [])
  const carry = reset ? jobCarry(o.job.posted(), lane, job, { posts: [...jobPostsOf(store)[lane] ?? [], ...last.posts], closing: last.closing }, o.job.carryCount(), o.job.carryChars()) : undefined
  const where = old ? `\n> The old session's transcript is ${o.job.project}/${old}.jsonl: read it only for what the task and this list leave out.` : ''
  const list = carry?.text ? { text: `${carry.text}${where}`, ...old && { past: old } } : undefined
  return { reset, carry: o.job.carryCount() > 0 ? list ?? owedOf(store)[lane] : undefined, kept: carry?.kept, next: reset ? 1 : n + 1 }
}

export function keepPosts(store: Store, lane: string, fresh: ReturnType<typeof planFresh>) {
  oweCarry(store, lane, fresh.carry)
  if (fresh.kept) store.save('jobPosts', { ...jobPostsOf(store), [lane]: fresh.kept })
}

export function countRun(store: Store, lane: string, fresh: ReturnType<typeof planFresh>) {
  store.save('jobRuns', { ...(store.load('jobRuns') as Record<string, number> ?? {}), [lane]: fresh.next })
  oweCarry(store, lane, undefined)
}

export function endGoneLanes({ o, store }: Pick<Lanes, 'o' | 'store'>) {
  const live = new Set(store.schedules().map(s => jobLane(s.key, s.id)))
  const counts = (store.load('jobRuns') ?? {}) as Record<string, number>
  for (const k of new Set([...Object.keys(store.sessions()), ...Object.keys(counts)])) {
    if (!isJobLane(k) || live.has(k) || o.ready(k) !== 'ready') continue
    o.job.end(k); store.forget(k)
    const posts = jobPostsOf(store)
    oweCarry(store, k, undefined); delete counts[k]; delete posts[k]; store.save('jobRuns', counts); store.save('jobPosts', posts)
  }
}
