import { answersInThread } from '../core/blocks.ts'
import { unanswered } from '../core/ledgers.ts'
import { ownerLines } from '../core/messages.ts'
import type { Task } from '../core/task.ts'
import { cutLine, type Cut } from '../core/unfinished.ts'
import type { RunnerCause } from '../core/runner-health.ts'

type Marks = { seen: (t: Task) => void; cut: (t: Task) => void; stopped: (t: Task) => void }
type Options = { marks: Marks; posted: () => string; say: (t: Task, text: string) => void; tellOwner: (text: string) => void }

const asked = (t: Task) => !!t.origin.ts && !t.scheduled

export function turnEnds(o: Options) {
  const tell = (t: Task, why: Cut, cause: RunnerCause | undefined, told: Set<string>) => {
    const line = cutLine(why, !unanswered([t], o.posted()).length, cause)
    const thread = `${t.meta.channel}:${t.meta.thread_ts}`
    if (!line || told.has(thread)) return
    told.add(thread)
    if (answersInThread(t)) o.say(t, line)
    else o.tellOwner(ownerLines.turnUnfinished(t.meta.place, line))
  }
  return {
    ended(tasks: Task[]) { for (const t of unanswered(tasks, o.posted())) if (answersInThread(t)) o.marks.seen(t) },
    cut(tasks: Task[], why: Cut, cause?: RunnerCause) {
      const told = new Set<string>()
      for (const t of tasks.filter(asked)) {
        if (answersInThread(t)) o.marks[why === 'stopped' ? 'stopped' : 'cut'](t)
        tell(t, why, cause, told)
      }
    },
  }
}
