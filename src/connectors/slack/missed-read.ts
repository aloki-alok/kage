import type { WebClient } from '@slack/web-api'
import type { Ids } from '../../core/gate.ts'
import type { SlackMessage } from '../../core/slack-message.ts'
import { tsAfter } from '../../core/thread-delta.ts'
import { log } from '../../runtime/log.ts'
import type { Inbox } from '../../runtime/store.ts'
import { SLACK_FAULTS } from './owner-outbox.ts'

const PAGE = 100
const DM_PAGES = 5
const DM_THREADS = 20
const LOOKUPS = 20

export const NEEDS_PERSON = new Set(['missing_scope', 'invalid_auth', 'not_authed', 'token_revoked', 'token_expired', 'account_inactive', 'no_permission', 'not_allowed_token_type'])

export type Reader = { hub: Pick<Inbox, 'has'> & { sessionThreads?(chat: string): string[] }; bot: WebClient; user: WebClient; ids: Ids }
export type Found = { message: SlackMessage; link?: string; answered?: boolean; unread?: boolean }
export type Read = { found: Found[]; more: boolean }

export const slackCode = (e: unknown) => (e as { data?: { error?: string } } | undefined)?.data?.error
export const sourceOf = (m: { channel: string; ts: string }) => `slack:${m.channel}:${m.ts}`

function unreadable(e: unknown): void {
  const code = slackCode(e)
  if (!code || SLACK_FAULTS.has(code) || NEEDS_PERSON.has(code)) throw e
  log('slack catch-up could not read a thread', code)
}

export async function dmSince(o: Reader, since: string): Promise<Read> {
  const channel = o.ids.botDm
  const top: (SlackMessage & { latest_reply?: string })[] = []
  let cursor: string | undefined, pages = 0, more = false
  do {
    const r = await o.bot.conversations.history({ channel, limit: PAGE, ...(cursor && { cursor }) })
    top.push(...(r.messages ?? []) as SlackMessage[])
    cursor = r.response_metadata?.next_cursor || undefined
  } while (cursor && ++pages < DM_PAGES && tsAfter(top.at(-1)?.ts ?? '0', since))
  const replied = top.filter(m => tsAfter(m.latest_reply ?? '0', since)).map(m => m.ts)
  const listed = new Set(top.map(m => m.ts))
  const threads = [...replied.slice(0, DM_THREADS), ...(o.hub.sessionThreads?.(channel) ?? []).filter(ts => !listed.has(ts))]
  const all: SlackMessage[] = [...top]
  for (const ts of threads) {
    try {
      const r = await o.bot.conversations.replies({ channel, ts, oldest: since, limit: PAGE })
      all.push(...((r.messages ?? []) as SlackMessage[]).filter(m => m.ts !== ts))
      more ||= !!r.has_more
    } catch (e) {
      if (slackCode(e) === 'thread_not_found') continue
      unreadable(e)
      more = true
    }
  }
  const found = all.filter(m => m.user === o.ids.owner && tsAfter(m.ts, since)).map(m => ({ message: { ...m, channel, channel_type: 'im' } }))
  return { found, more: more || replied.length > DM_THREADS || (!!cursor && tsAfter(top.at(-1)?.ts ?? '0', since)) }
}

type Match = { ts?: string; user?: string; permalink?: string; channel?: { id?: string; is_im?: boolean; is_mpim?: boolean } }

async function readMatch(o: Reader, x: Match, channel: string, ts: string): Promise<Found | undefined> {
  const root = /[?&]thread_ts=([\d.]+)/.exec(x.permalink ?? '')?.[1] ?? ts
  const r = await o.user.conversations.replies({ channel, ts: root, oldest: ts, inclusive: true, limit: PAGE })
  const thread = (r.messages ?? []) as SlackMessage[]
  const message = thread.find(m => m.ts === ts)
  const answered = x.user !== o.ids.owner && thread.some(m => tsAfter(m.ts, ts) && !!m.user && m.user !== x.user && !m.bot_id && !m.app_id)
  const channel_type = x.channel?.is_im || channel.startsWith('D') ? 'im' : x.channel?.is_mpim ? 'mpim' : 'channel'
  return message && { message: { ...message, channel, channel_type }, link: x.permalink, answered }
}

export async function tagsSince(o: Reader, since: string): Promise<Read> {
  const r = await o.user.search.messages({ query: `<@${o.ids.bot}>`, sort: 'timestamp', sort_dir: 'desc', count: PAGE })
  const matches = (r.messages?.matches ?? []) as Match[]
  const found: Found[] = []
  let lookups = 0, more = matches.length === PAGE && tsAfter(matches.at(-1)?.ts ?? '0', since)
  for (const x of matches) {
    const channel = x.channel?.id, ts = x.ts
    const listed = x.user === o.ids.owner || o.ids.teammates.includes(x.user ?? '')
    if (!ts || !channel || !listed || !tsAfter(ts, since) || o.hub.has(sourceOf({ channel, ts }))) continue
    const unread: Found = { message: { channel, ts, user: x.user, text: '' }, link: x.permalink, unread: true }
    if (++lookups > LOOKUPS) { found.push(unread); continue }
    try {
      const got = await readMatch(o, x, channel, ts)
      if (got) found.push(got)
    } catch (e) {
      unreadable(e)
      found.push(unread)
    }
  }
  return { found, more }
}
