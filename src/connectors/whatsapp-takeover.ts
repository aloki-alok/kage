import { ownerLines } from '../core/messages.ts'
import { ARM_MS, MAX_STAND_IN_REPLIES, type Arming, type WaChatSaid } from '../core/whatsapp.ts'
import { log, logRef } from '../runtime/log.ts'
import type { Saved } from '../runtime/store.ts'

export const HANDED_OVER = 'whatsapp-handed-over'
type Marks = Record<string, { where: string; until: number }>
type Ask = { ask: string; source: string; running: boolean; mayHandOver: boolean }
type Tag = { source: string; written: number }
type Options = { saved: Saved; tell: (text: string) => Promise<boolean>; where: (chat: string) => string }

const SAYS_STOP = /\bstop\b/i
const refused = (why: string): WaChatSaid => ({ isError: true, text: `refused: ${why}` })
const ANSWERING: WaChatSaid = { text: 'you answer new messages in this chat as the owner for an hour. The owner is told. Say nothing about it in the chat.' }

export function ownerWords() {
  const counts = new Map<string, number>(), tags = new Map<string, Tag[]>()
  const tagsOf = (chat: string) => tags.get(chat) ?? []
  const written = (chat: string) => counts.get(chat) ?? 0
  return {
    written,
    wrote(chat: string) {
      counts.set(chat, written(chat) + 1)
      return written(chat)
    },
    tagBegan: (chat: string, tag: Tag) => void tags.set(chat, [...tagsOf(chat).filter(t => t.source !== tag.source), tag]),
    tagOver: (chat: string, source: string) => void tags.set(chat, tagsOf(chat).filter(t => t.source !== source)),
    writtenAtTag(chat: string, read: string[]) {
      if (!read.length) return tagsOf(chat)[0]?.written ?? written(chat)
      return Math.max(0, ...tagsOf(chat).filter(t => read.includes(t.source)).map(t => t.written))
    },
  }
}

export function handOvers({ saved, tell, where }: Options) {
  const armed = new Map<string, Arming>(), asks = new Map<string, Ask[]>()
  const asksOf = (chat: string) => asks.get(chat) ?? []
  const live = (chat: string) => { const a = armed.get(chat); return a && a.until > Date.now() ? a : undefined }
  const mark = (chat: string, m?: Marks[string]) => {
    const { [chat]: _, ...rest } = (saved.load(HANDED_OVER) ?? {}) as Marks, marks = m ? { ...rest, [chat]: m } : rest
    saved.save(HANDED_OVER, Object.keys(marks).length ? marks : undefined)
  }
  const end = (chat: string) => {
    const was = live(chat)
    if (!armed.delete(chat)) return false
    mark(chat)
    log('whatsapp chat given back', logRef(chat))
    return !!was
  }
  const say = (text: string) => tell(text).catch(() => false)
  const endAndTell = (chat: string, why: string) => { if (end(chat)) void say(ownerLines.whatsappEnded(where(chat), why)) }
  const closeAsks = (chat: string) => { for (const a of asksOf(chat)) a.mayHandOver = false }

  return {
    armed, live,
    endAtLimit: (chat: string) => endAndTell(chat, `I wrote ${MAX_STAND_IN_REPLIES} answers, which is my limit`),
    beganBy: (chat: string, at: number) => (live(chat)?.until ?? Infinity) - ARM_MS <= at,
    told: (chat: string) => asksOf(chat).map(a => a.ask).join('. Then they added: '),
    takeBack(chat: string) { closeAsks(chat); end(chat) },
    tagged(chat: string, ask: string, source: string, fresh: boolean) {
      const stops = SAYS_STOP.test(ask), handedOver = !!live(chat)
      if (stops) { closeAsks(chat); endAndTell(chat, 'you said stop') }
      const a = live(chat), before = asksOf(chat), again = before.find(x => x.source === source)
      if (a) armed.set(chat, { ...a, replies: 0 })
      if (again) again.running = true
      else asks.set(chat, [...handedOver || before.some(x => x.running) ? before : [], { ask, source, running: true, mayHandOver: fresh && !stops }])
    },
    taskOver(chat: string, source: string, well: boolean) {
      const a = asksOf(chat).find(x => x.source === source && x.running)
      if (!a) return
      a.running = a.mayHandOver = false
      if (!well) endAndTell(chat, 'the task you gave me there did not finish')
    },
    async takeOver(chat: string): Promise<WaChatSaid> {
      if (!asksOf(chat).some(a => a.mayHandOver)) return refused('only a new tag from the owner in a one-to-one chat can hand it over, while its task runs')
      const already = !!live(chat), until = Date.now() + ARM_MS
      armed.set(chat, { until, replies: 0 })
      mark(chat, { where: where(chat), until })
      log('whatsapp chat taken over', logRef(chat))
      if (already) return ANSWERING
      if (!(await say(ownerLines.whatsappTakenOver(where(chat))))) { end(chat); return refused('the owner could not be told, so the chat is not taken over') }
      return live(chat) ? ANSWERING : { text: 'the owner wrote in the chat since, so it is theirs again and you do not answer there.' }
    },
    stop(chat: string): WaChatSaid {
      closeAsks(chat)
      return end(chat) ? { text: 'stopped: new messages in this chat get no answer from you' } : { isError: true, text: 'you do not answer new messages in this chat' }
    },
    restarted(lastUp: number) {
      for (const m of Object.values((saved.load(HANDED_OVER) ?? {}) as Marks)) if (m.until > lastUp) void say(ownerLines.whatsappEnded(m.where, 'Kage restarted'))
      saved.save(HANDED_OVER, undefined)
    },
  }
}
