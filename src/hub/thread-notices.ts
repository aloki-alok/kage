import type { WebClient } from '@slack/web-api'
import { blockedTask, planDrop } from '../core/blocks.ts'
import { isOffSlack } from '../core/conversations.ts'
import { ownerLines } from '../core/messages.ts'
import type { Task } from '../core/task.ts'
import { postAsKage } from '../runtime/kage-tools.ts'
import type { Ledgers } from '../runtime/ledger.ts'
import { log, logKey } from '../runtime/log.ts'

type Options = {
  where: (t: Task) => string; title: string; side: () => { bot: WebClient; user: WebClient; off: boolean }
  say: (text: string) => unknown; ledgers: Pick<Ledgers, 'add'>; emit: (key: string, kind: 'refusal', detail: string) => void
  over: (t: Task, well: boolean) => void
  hide: (s: string) => string
}

const noThread = (t: Task) => isOffSlack(t.meta.channel) && t.meta.channel !== 'mac'

export function threadNotices(o: Options) {
  const postNotice = (key: string, t: Task, text: string, kind: string, countsAs?: 'hub') => t.asOwner ? void o.say(ownerLines.followNote(t.meta.place, text)) : noThread(t) ? void o.say(ownerLines.turnUnfinished(o.where(t), text)) : void postAsKage({ title: o.title, ...o.side() }, t.meta.channel, t.meta.thread_ts || undefined, text).then(
    r => o.ledgers.add('posted', [t.meta.channel, r.ts, countsAs ?? r.by, key], `notice:${kind}`),
    e => { log(`could not post the ${kind} notice`, logKey(key), e?.data?.error ?? e); if (o.side().off || !isOffSlack(t.meta.channel)) void o.say(ownerLines.noticeRefused(t.meta.place, text)) })
  const sayInThread = (key: string, t: Task, text: string) => postNotice(key, t, text, 'blocked')
  const dropToldOwner = new Set<string>()
  function dropped(key: string, turn: Task[], reason: string, kind: string) {
    log('a hook dropped the prompt in', logKey(key), kind)
    o.emit(key, 'refusal', `hook: ${kind}`)
    const p = planDrop(turn, reason, o.hide), t = blockedTask(turn)
    if (p.reply && t) sayInThread(key, t, p.reply)
    if (p.dm && !dropToldOwner.has(key)) { dropToldOwner.add(key); void o.say(p.dm) }
    turn.forEach(t => o.over(t, false))
  }
  const sayStillOpen = (t: Task, text: string) => postNotice(`${t.meta.channel}:${t.meta.thread_ts}`, t, text, 'quiet', 'hub')
  return { postNotice, sayInThread, sayStillOpen, dropped }
}
