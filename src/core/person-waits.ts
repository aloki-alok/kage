import { answersInThread } from './blocks.ts'
import { senderOf } from './gate.ts'
import type { Task } from './task.ts'

const LATE_MS = 5 * 60_000
const PEOPLE = new Set(['owner', 'trusted', 'teammate'])

export const personWaits = (t: Task) => !!t.from && answersInThread(t) && PEOPLE.has(senderOf(t))
  && !(t.agent || t.asOwner || t.scheduled || t.job || t.need || t.handoff || t.handover || t.resumed || t.nudged)

export const SILENT_NOTE = '(Kage: the person has seen no word from you for 90 seconds. Send one short line now with the reply tool that says what you are doing. This note comes once: after that line, post nothing more until you have the answer, then post the answer once.)'

function lateNote({ sentAt, now, asleepMs }: { sentAt: number; now: number; asleepMs: number }): string | undefined {
  const late = now - sentAt
  if (!(late >= LATE_MS) || asleepMs < late / 2) return undefined
  return `(This message was sent ${Math.round(late / 60_000)} minutes ago and reached you late, because this computer was asleep. Say so in a few words in your first reply.)`
}

export function saysLate(t: Task, now: number, asleep: (from: number, to: number) => number): Task {
  const sentAt = Number(t.origin.ts) * 1000, note = personWaits(t) ? lateNote({ sentAt, now, asleepMs: asleep(sentAt, now) }) : undefined
  return note ? { ...t, content: `${t.content}\n\n${note}` } : t
}
