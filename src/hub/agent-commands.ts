import { agentChat, isAgentChat, isCodingAgent, taskFromAgent, type CodingAgent } from '../core/coding-agents.ts'
import { sessionKey, type Conversation } from '../core/conversations.ts'
import type { Delivery } from '../core/sessions.ts'
import type { Task } from '../core/task.ts'

type Options = {
  ownerId: () => string; newId: () => string; hide: (s: string) => string
  lost: () => { refused: string } | undefined
  place: (key: string) => string | undefined
  deliver: (c: Conversation, task: Task, place: string) => Delivery
  failed: (task: Task) => void
}
type Answer = { ok: true; key: string; held?: true } | { refused: string }

function send(o: Options, agent: CodingAgent, chat: string, place: string, text: string): Answer {
  const conversation: Conversation = { connector: 'mac', chat, kind: 'chat' }
  const task = taskFromAgent(agent, chat, place, text, o.ownerId() || 'owner')
  const result = o.deliver(conversation, task, place)
  if (result === 'failed') { o.failed(task); return { refused: 'could not start a session for this chat' } }
  return { ok: true, key: sessionKey(conversation), ...result === 'held' && { held: true } }
}

export function agentCommands(o: Options) {
  const checked = (agent: string, said: string, to: (agent: CodingAgent, text: string) => Answer): Answer => {
    const text = said.trim()
    if (!isCodingAgent(agent)) return { refused: 'Kage does not know that agent' }
    if (!text) return { refused: 'empty message' }
    return o.lost() ?? to(agent, text)
  }
  return {
    start: (from: string, said: string) => checked(from, said, (agent, text) => send(o, agent, agentChat(agent, o.newId()), o.hide(text).split('\n')[0]!.slice(0, 60), text)),
    tell: (from: string, key: string, said: string) => checked(from, said, (agent, text) => {
      if (!isAgentChat(key)) return { refused: 'that chat belongs to the owner, and an agent writes only in chats an agent started (kage thread start opens one)' }
      const place = o.place(key)
      return place === undefined ? { refused: 'no thread with that key' } : send(o, agent, key.slice('mac:'.length), place, text)
    }),
  }
}
