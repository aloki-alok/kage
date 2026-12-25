import type { Arming, WaChatSaid } from '../core/whatsapp.ts'
import { log, logRef } from '../runtime/log.ts'

export type Tag = { ask: string; source: string; open: boolean }
type Chats = { armed: Map<string, Arming>; tags: Map<string, Tag> }

export function noteTag({ armed, tags }: Chats, chat: string, tag: Tag) {
  tags.set(chat, tag)
  const a = armed.get(chat)
  if (a) armed.set(chat, { ...a, replies: 0 })
}

const refused = (why: string): WaChatSaid => ({ isError: true, text: `refused: ${why}` })

export async function takeOver({ armed, tags }: Chats, chat: string, ms: number, tellOwner: () => Promise<boolean>): Promise<WaChatSaid> {
  const tag = tags.get(chat)
  if (!tag?.open) return refused('only a new tag from the owner in a one-to-one chat can hand it over, while its task runs')
  const already = (armed.get(chat)?.until ?? 0) > Date.now()
  if (!already && !(await tellOwner().catch(() => false))) return refused('the owner could not be told, so the chat is not taken over')
  if (tags.get(chat) !== tag || !tag.open) return refused('the owner wrote in the chat again, or the task ended')
  armed.set(chat, { until: Date.now() + ms, replies: 0 })
  log('whatsapp chat taken over', logRef(chat))
  return { text: 'you answer new messages in this chat as the owner for an hour. The owner is told. Say nothing about it in the chat.' }
}

export function stopAnswering({ armed }: Chats, chat: string): WaChatSaid {
  if (!armed.delete(chat)) return { isError: true, text: 'you do not answer new messages in this chat' }
  log('whatsapp chat given back', logRef(chat))
  return { text: 'stopped: new messages in this chat get no answer from you' }
}
