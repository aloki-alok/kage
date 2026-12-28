import { answersInThread } from '../core/blocks.ts'
import { unanswered } from '../core/ledgers.ts'
import { ownerLines } from '../core/messages.ts'
import type { Task } from '../core/task.ts'
import { findSecret, safeReply } from '../core/outbound.ts'
import { CATCH_UP } from '../core/cron.ts'
import { NOTHING_POSTED_NOTE, quietLine, quietSpan, RESUME_NOTE } from '../core/unfinished.ts'
import { senderOf, teammateOf } from '../core/gate.ts'
import type { OpenTurn } from '../runtime/open-turns.ts'
import { cutLine, silentOnPurpose, type Cut, type Unreplied } from '../core/unfinished.ts'
import type { RunnerCause } from '../core/runner-health.ts'
import { rerunOf } from '../core/rerun.ts'

type Marks = { seen: (t: Task) => void; cut: (t: Task) => void; stopped: (t: Task) => void }
type Options = { over: (t: Task, well: boolean) => void; where: (t: Task) => string; wake: (key: string, t: Task) => void; jobRan: (id: string, ok: boolean) => void; handed: (t: Task) => void; marks: Marks; posted: () => string; say: (t: Task, text: string) => void; note: (t: Task, text: string) => void; tellOwner: (text: string) => void; mayStop: (by: string, key: string) => boolean; hide: (s: string) => string }

type Resume<R extends OpenTurn> = {
  known: (key: string) => boolean; send: (key: string, t: Task) => string
  note?: (key: string, t: Task, since: number) => string
  held?: (t: Task) => boolean; handed?: (t: Task) => void; scheduled?: (job: string) => boolean
  first?: (row: R) => boolean; replay?: (row: R) => boolean; drop?: (row: R) => void
}

const asked = (t: Task) => !!t.origin.ts && !t.scheduled

const withoutPings = (text: string) => safeReply(text).replace(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g, '$1')

const someoneWaitsOutside = (t: Task) => asked(t) && !t.job && (t.meta.channel === 'email' || t.meta.channel === 'whatsapp')

function nothingSentLines({ tasks, wrote }: Unreplied, where: Options['where'], hide: Options['hide']): string[] {
  if (silentOnPurpose(wrote)) return []
  const perThread = new Map(tasks.filter(someoneWaitsOutside).map(t => [`${t.meta.channel}:${t.meta.thread_ts}`, t]))
  return [...perThread.values()].map(t => ownerLines.nothingSent(where(t), hide(wrote), !!t.resumed))
}

const ranBefore = (t: Task) => t.reached === 'tools' || !!t.resumed
const lostInApp = (t: Task, why: Cut) => t.meta.channel === 'mac' && !t.scheduled && (why === 'restarted' || why === 'unread' || why === 'limit' || why === 'failed')

const awaitsWords = (t: Task) => asked(t) && answersInThread(t) && !t.nudged && !t.job && !t.need && !t.handoff && !t.asOwner && !(t.agent && !t.agent.person)

function tellResult(o: Options, t: Task) {
  const { name, back, noticed } = t.handover!
  if (noticed) return
  o.tellOwner(ownerLines.handedResult(name, o.where(t), findSecret(back!) ? 'I am not showing it, because it looks like it holds a key or secret. Ask that chat for it.' : withoutPings(back!)))
}

function leftToSchedule<R extends OpenTurn>(row: R, to: Resume<R>): boolean {
  const { sent, task } = row
  if (sent && task.due) to.handed?.(task)
  if (sent || !task.due || !to.scheduled?.(task.job!)) return false
  to.drop?.(row)
  return true
}

function runAgain<R extends OpenTurn>(row: R, now: number, to: Resume<R>): boolean {
  const { key, at, sent, unread, task } = row
  const never = !sent || (unread && !task.reached)
  const reached = !never && (to.known(key) || task.reached === 'tools') ? task.reached ?? 'claude' : undefined
  if (!(now - at < CATCH_UP) || rerunOf(reached, !!task.resumed || to.first?.(row) === false) === 'stop') return false
  if (!reached && to.replay?.(row)) return true
  if (!sent || !to.known(key)) return false
  const content = RESUME_NOTE + (to.note?.(key, task, task.since ?? at) ?? '')
  return to.send(key, { ...task, content, resumed: true, rerun: 'restart', replayed: true }) !== 'failed'
}

export function turnEnds(o: Options) {
  const replied = (t: Task) => !unanswered([t], o.posted()).length
  const markCut = (t: Task, why: Cut) => {
    if (why === 'left' && replied(t)) return
    o.marks[why === 'stopped' ? 'stopped' : why === 'blocked' ? 'seen' : 'cut'](t)
  }
  const tell = (t: Task, why: Cut, cause: RunnerCause | undefined, told: Set<string>) => {
    const line = cutLine(why, replied(t), cause, ranBefore(t))
    const thread = `${t.meta.channel}:${t.meta.thread_ts}`
    if (!line || told.has(thread)) return
    told.add(thread)
    if (answersInThread(t)) o.say(t, line)
    else o.tellOwner(ownerLines.turnUnfinished(o.where(t), line))
  }
  const jobs = (tasks: Task[], ok: boolean) => { for (const t of tasks) if (t.job) o.jobRan(t.job, ok) }
  const cut = (tasks: Task[], why: Cut, cause?: RunnerCause) => {
    const told = new Set<string>()
    tasks.forEach(t => o.over(t, false))
    tasks.forEach(t => o.handed(t))
    if (why !== 'stopped') {
      jobs(tasks, false)
      for (const t of tasks) if (t.once && t.job) o.tellOwner(ownerLines.onceCut(t.job, o.where(t)))
    }
    for (const t of tasks) if (lostInApp(t, why)) o.tellOwner(ownerLines.turnUnfinished(t.meta.place, cutLine(why, false, cause, ranBefore(t))!))
    for (const t of tasks.filter(asked)) {
      if (answersInThread(t)) markCut(t, why)
      tell(t, why, cause, told)
    }
  }
  return {
    cut,
    quiet(tasks: Task[], ms: number, key: string) {
      const mayEnd = (t: Task) => !t.agent && o.mayStop(t.from ?? teammateOf(t.content)?.id ?? '', key)
      for (const group of Map.groupBy(tasks, t => `${t.meta.channel}:${t.meta.thread_ts}`).values()) {
        const theirs = group.filter(t => senderOf(t) !== 'owner'), t = theirs[0] ?? group[0]!
        const inThread = asked(t) && answersInThread(t) && !t.asOwner
        if (inThread) o.note(t, quietLine(ms, theirs.every(mayEnd)))
        if (theirs.length || !inThread) o.tellOwner(ownerLines.turnQuiet(o.where(t), quietSpan(ms), inThread))
      }
    },
    restarted<R extends OpenTurn>(rows: R[], now: number, to: Resume<R>) {
      for (const row of rows) if (!to.held?.(row.task) && !leftToSchedule(row, to) && !runAgain(row, now, to)) {
        cut([row.task], row.sent ? 'restarted' : 'unread')
        to.drop?.(row)
      }
    },
    ended(tasks: Task[], unsaid?: string, unreplied?: Unreplied, dropped: Task[] = []) {
      for (const t of dropped) tellResult(o, t)
      jobs(tasks, true)
      if (unreplied) nothingSentLines(unreplied, o.where, o.hide).forEach(line => o.tellOwner(line))
      tasks.forEach(t => o.over(t, true))
      const quiet = unanswered(tasks, o.posted()).filter(answersInThread)
      const last = unsaid === undefined ? undefined : quiet.findLast(awaitsWords)
      for (const t of quiet) if (t !== last) o.marks.seen(t)
      if (last) o.wake(unsaid!, { ...last, content: NOTHING_POSTED_NOTE, nudged: true, replayed: true })
    },
  }
}
