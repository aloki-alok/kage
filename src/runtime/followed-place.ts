import type { FollowDesk } from '../core/follow.ts'
import { senderOf, type Sender } from '../core/gate.ts'
import { ownerPost, safeReply, splitForSlack } from '../core/outbound.ts'
import type { Task } from '../core/task.ts'
import type { KageTool } from './kage-tools.ts'

const CLOSED = new Set(['send_file', 'make_canvas', 'link_issue', 'schedule'])

export type FollowedPlace = { heard(m: Task): void; task(): Task | undefined; in(channel: string): Task | undefined }

export function followedPlace(turn: (() => Task[]) | undefined, turnSender: () => Sender | undefined): FollowedPlace {
  const last = new Map<string, Task>()
  const task = () => turn?.().findLast(m => m.asOwner) ?? [...last.values()].at(-1)
  return {
    heard(m) {
      const key = `${m.meta.channel}:${m.meta.thread_ts}`
      const now = turnSender(), sharesLowerTurn = now !== undefined && now !== senderOf(m)
      if (m.asOwner || !sharesLowerTurn) last.delete(key)
      if (m.asOwner) last.set(key, m)
    },
    task,
    in(channel) {
      const now = task()
      return now?.meta.channel === channel ? now : undefined
    },
  }
}

export const closedIn = (place: FollowedPlace, ownerActs: (a: Record<string, unknown>) => boolean) => (tool: KageTool): KageTool => !CLOSED.has(tool.name) && tool.name !== 'message_people' ? tool : {
  ...tool,
  run: async args => place.task() && !(tool.name === 'message_people' && ownerActs(args)) ? { isError: true, text: 'refused: you carry on this conversation for the owner, so only reply posts here, in words. For anything else, tell the owner with reply private=true' } : tool.run(args),
}

export async function clearFor(desk: FollowDesk | undefined, task: Task, text: string): Promise<string | undefined> {
  return desk ? desk.clear(task, text) : 'not sent: this session cannot check a reply posted as the owner'
}

export async function postAsFollowed(o: { title: string; desk?: FollowDesk; send(a: { thread_ts?: string; text: string }): Promise<string> }, task: Task, thread_ts: string | undefined, text: string): Promise<{ held: string } | { sent: string[]; cut: boolean }> {
  if (thread_ts !== task.meta.thread_ts) return { held: `refused: you carry on one conversation here, and its thread_ts is ${task.meta.thread_ts}` }
  const clean = safeReply(text).trim()
  const held = clean ? await clearFor(o.desk, task, clean) : 'not sent: the reply is empty'
  if (held) return { held }
  const sent: string[] = []
  for (const part of splitForSlack(clean)) {
    if (sent.length && !o.desk?.live(task)) return { sent, cut: true }
    sent.push(await o.send({ ...task.asOwner === 'thread' && { thread_ts }, ...ownerPost(o.title, part, {}) }))
  }
  return { sent, cut: false }
}
