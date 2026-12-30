import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { doneRow, findThoughts, holdsThought, isOpenThought, keptRow, thoughtRefusal, type Thought } from '../../core/thoughts.ts'
import { askedByOwner } from '../../core/gate.ts'
import type { Task } from '../../core/task.ts'
import { inOwnersOwnChat, isOwnersOwnChat } from './owner-tools.ts'
import type { KageTool, ToolContext } from '../kage-tools.ts'

const refused = (text: string) => ({ isError: true as const, text })

const PRIVATE = "refused: the owner's thoughts are private. Only their own task in their own chat with you reaches them. Do not mention them here."
const SHARED_TURN = "not now: a job or someone else's task shares this turn, and only the owner's own messages reach the thoughts. Tell the owner to ask again in a new message."

const typedByOwner = (t: Task) => askedByOwner(t) && !t.relayed
const writtenIn = (t: Task, args: Record<string, unknown>) =>
  t.meta.channel === args.channel && (args.channel !== 'whatsapp' || t.meta.thread_ts === args.thread_ts)

function refusal(c: ToolContext, args: Record<string, unknown>): string | undefined {
  const open = c.o.turn?.() ?? []
  const ownerWroteHere = isOwnersOwnChat(c, args) && open.some(t => typedByOwner(t) && writtenIn(t, args))
  if (!ownerWroteHere) return PRIVATE
  if (args.action === 'keep') return undefined
  return open.every(typedByOwner) && inOwnersOwnChat(c, args) ? undefined : SHARED_TURN
}

export function thoughtTools(c: ToolContext): KageTool[] {
  const { o, s } = c
  if (c.name || o.dreaming || o.dreamLessons) return []
  return [{
    name: 'thought',
    description: `The owner's private thoughts and to-dos, kept on this computer. keep: the owner drops a thought, an idea or something to do later and asks for nothing now. Save it in their exact words. You pick kind (todo when it is something to do, else note) and day (only when their words name or clearly imply one), and never ask about either. A thought with a day comes back in their daily note that day. find: search by words when the owner asks what they noted, or leave text out for the newest. done: the owner finished or dropped it. Only in the owner's own private chat with you.`,
    shape: {
      channel: s.describe('channel attribute from the task tag'),
      thread_ts: s.describe('thread_ts attribute from the task tag'),
      action: z.enum(['keep', 'find', 'done']),
      text: s.optional().describe("the owner's exact words for keep, or the words to look for"),
      kind: z.enum(['note', 'todo']).optional(),
      day: s.optional().describe('YYYY-MM-DD, the day it should come back'),
      id: s.optional().describe('the id from find, for done'),
    },
    async run(args) {
      const no = refusal(c, args)
      if (no) return refused(no)
      const a = args as { action: 'keep' | 'find' | 'done'; text?: string; kind?: Thought['kind']; day?: string; id?: string }
      const text = a.text ?? '', day = a.day ?? '', saved = c.ledger('thoughts')
      if (a.action === 'keep') {
        const why = thoughtRefusal(text, day)
        if (why) return refused(`not saved: ${why}`)
        const thought = { kind: a.kind ?? 'note', day, text }
        if (!holdsThought(saved, thought)) c.append('thoughts', keptRow({ id: randomBytes(4).toString('hex'), ...thought }))
        if (!holdsThought(c.ledger('thoughts'), thought)) return refused('not saved: this computer could not write it down, maybe because the disk is full. Tell the owner, and give their words back so they are not lost.')
        return { text: 'Saved. Tell the owner "Saved." and nothing else.' }
      }
      if (a.action === 'done') {
        if (!a.id || !isOpenThought(saved, a.id)) return refused('no open thought has that id. Use find to get it.')
        c.append('thoughts', doneRow(a.id))
        return { text: 'Ticked off.' }
      }
      const found = findThoughts(saved, text)
      const lines = (list: Thought[]) => list.map(t => `${t.id} ${t.kind}${t.day ? ` for ${t.day}` : ''}: ${t.text}`).join('\n')
      if (found.length) return { text: lines(found) }
      const newest = text ? findThoughts(saved, '') : []
      return { text: newest.length ? `No thought has those words. The newest ones, in case one fits:\n${lines(newest)}` : 'Nothing saved yet.' }
    },
  }]
}
