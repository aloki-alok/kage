import { SEEN_REACTION } from '../../core/blocks.ts'
import type { Task } from '../../core/task.ts'

export const PICKED_UP = 'ninja'
export const FAILED = 'warning'
const WAITING = 'hourglass_flowing_sand'
const STOPPED = 'octagonal_sign'

type React = (channel: string, ts: string, name: string) => Promise<boolean>
type Unreact = (channel: string, ts: string, name: string) => void

export function turnMarks(react: React, unreact: Unreact) {
  const queued = new Set<string>()
  const idOf = (channel: string, ts: string) => `${channel}:${ts}`
  const delivered = ({ origin }: Task) => { if (queued.delete(idOf(origin.channel, origin.ts))) unreact(origin.channel, origin.ts, WAITING) }
  const end = (task: Task, mark: string) => {
    delivered(task)
    unreact(task.origin.channel, task.origin.ts, PICKED_UP)
    return react(task.origin.channel, task.origin.ts, mark)
  }
  return {
    delivered,
    expect: (channel: string, ts: string) => void queued.add(idOf(channel, ts)),
    queued: (channel: string, ts: string) => { queued.add(idOf(channel, ts)); void react(channel, ts, WAITING) },
    started: (channel: string, ts: string) => { queued.delete(idOf(channel, ts)); unreact(channel, ts, WAITING) },
    failed: (task: Task) => react(task.origin.channel, task.origin.ts, FAILED),
    seen: (task: Task) => void end(task, SEEN_REACTION),
    cut: (task: Task) => void end(task, FAILED),
    stopped: (task: Task) => void end(task, STOPPED),
  }
}
