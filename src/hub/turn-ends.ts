import { answersInThread } from '../core/blocks.ts'
import { unanswered } from '../core/ledgers.ts'
import { ownerLines } from '../core/messages.ts'
import type { Task } from '../core/task.ts'
import { findSecret, safeReply } from '../core/outbound.ts'
import { CATCH_UP } from '../core/cron.ts'
import { NOTHING_POSTED_NOTE, quietLine, quietSpan, RESUME_NOTE } from '../core/unfinished.ts'
import { senderOf, teammateOf } from '../core/gate.ts'
import type { OpenTurn } from '../runtime/open-turns.ts'
import { onlyHandsOver } from '../core/whatsapp.ts'
import { cutLine, silentOnPurpose, type Cut, type Unreplied } from '../core/unfinished.ts'
import type { RunnerCause } from '../core/runner-health.ts'

type Marks = { seen: (t: Task) => void; cut: (t: Task) => void; stopped: (t: Task) => void }
type Options = { over: (t: Task) => void; where: (t: Task) => string; wake: (key: string, t: Task) => void; jobRan: (id: string, ok: boolean) => void; marks: Marks; posted: () => string; say: (t: Task, text: string) => void; note: (t: Task, text: string) => void; tellOwner: (text: string) => void; mayStop: (by: string, key: string) => boolean }

type Resume = { known: (key: string) => boolean; send: (key: string, t: Task) => string }

const asked = (t: Task) => !!t.origin.ts && !t.scheduled

const withoutPings = (text: string) => safeReply(text).replace(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g, '$1')

const someoneWaitsOutside = (t: Task) => asked(t) && !t.job && (t.meta.channel === 'email' || t.meta.channel === 'whatsapp' && !onlyHandsOver(t.said ?? ''))

function nothingSentLines({ tasks, wrote }: Unreplied, where: Options['where']): string[] {
  if (silentOnPurpose(wrote)) return []
  const perThread = new Map(tasks.filter(someoneWaitsOutside).map(t => [`${t.meta.channel}:${t.meta.thread_ts}`, t]))
  return [...perThread.values()].map(t => ownerLines.nothingSent(where(t), wrote, !!t.resumed))
}

const lostInApp = (t: Task, why: Cut) => t.meta.channel === 'mac' && !t.scheduled && (why === 'restarted' || why === 'unread')

const awaitsWords = (t: Task) => asked(t) && answersInThread(t) && !t.nudged && !t.job && !t.need && !t.handoff && !t.asOwner && !(t.agent && !t.agent.person)

function tellResult(o: Options, t: Task) {
  const { name, back } = t.handover!
  o.tellOwner(ownerLines.handedResult(name, t.meta.place, findSecret(back!) ? 'I am not showing it, because it looks like it holds a key or secret. Ask that chat for it.' : withoutPings(back!)))
}

export function turnEnds(o: Options) {
  const replied = (t: Task) => !unanswered([t], o.posted()).length
  const markCut = (t: Task, why: Cut) => {
    if (why === 'left' && replied(t)) return
    o.marks[why === 'stopped' ? 'stopped' : why === 'blocked' ? 'seen' : 'cut'](t)
  }
  const tell = (t: Task, why: Cut, cause: RunnerCause | undefined, told: Set<string>) => {
    const line = cutLine(why, replied(t), cause)
    const thread = `${t.meta.channel}:${t.meta.thread_ts}`
    if (!line || told.has(thread)) return
    told.add(thread)
    if (answersInThread(t)) o.say(t, line)
    else o.tellOwner(ownerLines.turnUnfinished(t.meta.place, line))
  }
  const jobs = (tasks: Task[], ok: boolean) => { for (const t of tasks) if (t.job) o.jobRan(t.job, ok) }
  const cut = (tasks: Task[], why: Cut, cause?: RunnerCause) => {
    const told = new Set<string>()
    tasks.forEach(t => o.over(t))
    if (why !== 'stopped') {
      jobs(tasks, false)
      for (const t of tasks) if (t.once && t.job) o.tellOwner(ownerLines.onceCut(t.job, t.meta.place))
    }
    for (const t of tasks) if (lostInApp(t, why)) o.tellOwner(ownerLines.turnUnfinished(t.meta.place, cutLine(why, false, cause)!))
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
        if (theirs.length || !inThread) o.tellOwner(ownerLines.turnQuiet(t.meta.place, quietSpan(ms), inThread))
      }
    },
    restarted(rows: OpenTurn[], now: number, to: Resume) {
      for (const { key, at, sent, task } of rows) {
        if (task.once || task.scheduled) cut([task], 'restarted')
        else if (!sent) cut([task], 'unread')
        else if (task.resumed || !(now - at < CATCH_UP) || !to.known(key)) cut([task], 'restarted')
        else if (to.send(key, { ...task, content: RESUME_NOTE, resumed: true, replayed: true }) === 'failed') cut([task], 'restarted')
      }
    },
    ended(tasks: Task[], unsaid?: string, unreplied?: Unreplied, dropped: Task[] = []) {
      for (const t of dropped) tellResult(o, t)
      jobs(tasks, true)
      if (unreplied) nothingSentLines(unreplied, o.where).forEach(line => o.tellOwner(line))
      tasks.forEach(t => o.over(t))
      const quiet = unanswered(tasks, o.posted()).filter(answersInThread)
      const last = unsaid === undefined ? undefined : quiet.findLast(awaitsWords)
      for (const t of quiet) if (t !== last) o.marks.seen(t)
      if (last) o.wake(unsaid!, { ...last, content: NOTHING_POSTED_NOTE, nudged: true, replayed: true })
    },
  }
}
