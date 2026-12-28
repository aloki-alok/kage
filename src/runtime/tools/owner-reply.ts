import { ABOUT, isAbout } from '../../core/roundup.ts'
import type { Task } from '../../core/task.ts'
import type { Result, ToolContext } from '../kage-tools.ts'

type OwnerReplyArgs = { text: string; about?: string; detail?: boolean; waiting?: string; waiting_on?: string }

const MOST_WORDS = 60
const FENCED = /```[\s\S]*?```/g, LINK = /<https?:[^>]*>|https?:\/\/\S+/g

const wordsIn = (text: string) => text.replace(FENCED, ' ').replace(LINK, ' ').split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length

export function ownerReplyTooLong(c: ToolContext, a: OwnerReplyArgs): string | undefined {
  if (!c.o.calm?.on() || a.detail) return undefined
  const words = wordsIn(a.text)
  return words <= MOST_WORDS ? undefined : `not sent: this is ${words} words, and the owner reads about 40 in this DM. Send the answer, what it means for them, and what they must do, if anything. Leave the rest out: they ask for more when they want it. Set detail=true only when the owner's own message asked for the detail, a list, a draft or a document.`
}

const NEEDS_ABOUT = 'not sent: say what this post is about. Set about to customers_hurt (customers are hurt now), needs_owner (the owner must do something now), asked_for (this very post is what the owner asked to get at this time), news, or all_fine. The first three post at once. The last two wait for the daily roundup. A phone call you made does not replace the post.'

const repeats = (t: Task) => !!t.scheduled && !t.once && !t.handoff && !t.handover && !t.need

export function keptForRoundup(c: ToolContext, a: OwnerReplyArgs): Result | undefined {
  const turn = c.o.turn?.() ?? []
  if (!c.o.calm?.on() || !turn.length || (a.waiting?.trim() && a.waiting_on?.trim() === 'owner')) return undefined
  if (!turn.every(repeats)) return undefined
  if (!isAbout(a.about)) return { isError: true, text: NEEDS_ABOUT }
  if (ABOUT[a.about] === 'now') return undefined
  if (!c.o.calm.keep(turn[0]!.job ? `job ${turn[0]!.job}` : 'nightly review', a.text, a.about)) return undefined
  return { text: 'kept for the owner\'s daily roundup, not posted, because its label says nobody has to act now. Do not send it again.' }
}
