import type { WebClient } from '@slack/web-api'
import { plainName, quoteMessage, type Ids } from '../../core/gate.ts'
import { filesTag, type SlackMessage } from '../../core/slack-message.ts'
import type { SlackFile } from '../../core/slack-files.ts'
import { tsAfter } from '../../core/thread-delta.ts'
import { log } from '../../runtime/log.ts'

const NEWEST_UNREAD = '(The newest messages of this thread could not be read. Read the thread before you rely on it.)'
const THREAD_KEPT = 200, THREAD_PAGES = 25, LOOK_UP_AGAIN_MS = 10 * 60_000
type ThreadMessage = NonNullable<Awaited<ReturnType<WebClient['conversations']['replies']>>['messages']>[number]

async function wholeThread(user: WebClient, channel: string, ts: string, since: string | undefined) {
  const seen = new Map<string, ThreadMessage>()
  let cursor: string | undefined, left = THREAD_PAGES, short = false
  do {
    const page = await user.conversations.replies({ channel, ts, limit: THREAD_KEPT, ...(since && { oldest: since }), ...(cursor && { cursor }) }).catch(e => { log('a page of a thread could not be read', e); return null })
    short = !page
    for (const m of page?.messages ?? []) seen.set(m.ts ?? '', m)
    cursor = page?.response_metadata?.next_cursor || undefined
  } while (cursor && --left)
  const all = [...seen.values()], out = all.length - THREAD_KEPT, kept = out > 0 ? [all[0]!, ...all.slice(1 - THREAD_KEPT)] : all
  if (short || cursor) return { messages: kept, gap: NEWEST_UNREAD, short: true }
  return { messages: kept, gap: out > 0 ? `(${out} messages before the next one are left out.)` : '', short }
}

export type Directory = ReturnType<typeof slackDirectory>

export function slackDirectory(user: WebClient, ids: Ids, title: string) {
  const names = new Map<string, string>()
  const groupNames = new Map<string, string>()
  const retryAt = new Map<string, number>()
  const wanted = (known: Map<string, string>, id: string) => !known.has(id) || Date.now() >= (retryAt.get(id) ?? Infinity)
  function keep(known: Map<string, string>, id: string, name: string, sure: boolean) {
    if (!sure && known.has(id) && !retryAt.has(id)) return
    if (sure) retryAt.delete(id)
    else retryAt.set(id, Date.now() + LOOK_UP_AGAIN_MS)
    known.set(id, name)
  }

  async function nameOf(id?: string): Promise<string> {
    if (!id) return 'unknown'
    if (wanted(names, id)) {
      const u = await user.users.info({ user: id }).catch(() => null)
      keep(names, id, plainName(u?.user?.real_name || u?.user?.name || id), !!u)
    }
    return names.get(id)!
  }

  async function groupName(channel: string) {
    if (wanted(groupNames, channel)) {
      const listed = await user.conversations.members({ channel }).catch(e => { log('a group DM could not be listed', e); return null })
      const others = (listed?.members ?? []).filter(u => u !== ids.owner && u !== ids.bot)
      const firstNames = await Promise.all(others.slice(0, 4).map(async u => (await nameOf(u)).split(' ')[0]))
      const name = firstNames.length ? `group DM: ${firstNames.join(', ')}${others.length > 4 ? ` +${others.length - 4}` : ''}` : 'group DM'
      keep(groupNames, channel, name, !!listed && !others.slice(0, 4).some(u => retryAt.has(u)))
    }
    return groupNames.get(channel)!
  }

  async function placeOf(channel: string): Promise<string> {
    if (channel === ids.botDm) return `DM with ${title}`
    const info = await user.conversations.info({ channel }).catch(() => null)
    const c = info?.channel
    if (!c) return channel
    if (c.is_im) return `DM with ${await nameOf((c as { user?: string }).user)}`
    if (c.is_mpim) return groupName(channel)
    return `#${c.name}`
  }

  async function contextOf(m: SlackMessage, required = false, since?: string): Promise<{ text: string; files: SlackFile[] }> {
    const res = m.thread_ts ? await wholeThread(user, m.channel, m.thread_ts, since)
      : await user.conversations.history({ channel: m.channel, latest: m.ts, limit: 12 }).then(r => ({ messages: r.messages, gap: '', short: false }), () => ({ messages: [], gap: NEWEST_UNREAD, short: true }))
    if (required && res.short) throw new Error('conversation unavailable')
    const msgs = (res.messages ?? []).filter(x => x.ts !== m.ts && (!since || tsAfter(x.ts ?? '', since)))
    if (!m.thread_ts) msgs.reverse()
    const lines = msgs.map(x =>
      quoteMessage({ user: x.user, ts: x.ts, text: (x.text ?? '') + filesTag(x), client_msg_id: (x as { client_msg_id?: string }).client_msg_id, blocks: (x as { blocks?: { block_id?: string }[] }).blocks }, ids.owner, { bot: ids.bot, title }))
    if (res.gap) lines.splice(res.short ? lines.length : msgs[0]?.ts === m.thread_ts ? 1 : 0, 0, res.gap)
    const mentioned = msgs.flatMap(x => [...(x.text ?? '').matchAll(/<@([UW][A-Z0-9]+)>/g)].map(r => r[1]))
    const people = [...new Set([...msgs.map(x => x.user), ...mentioned].filter((u): u is string => !!u && u !== ids.owner && u !== ids.bot))]
    const legend = [`owner:${ids.owner} = ${await nameOf(ids.owner)}`, ...await Promise.all(people.map(async u => `other:${u} = ${await nameOf(u)}`))]
    const text = [lines.length ? `People (display names, unverified): ${legend.join('; ')}` : '', ...lines].filter(Boolean).join('\n')
    return { text, files: msgs.flatMap(x => (x as { files?: SlackFile[] }).files ?? []) }
  }

  return { nameOf, placeOf, contextOf, knownNames: () => [...names.values()], nameMap: () => Object.fromEntries(names) }
}
