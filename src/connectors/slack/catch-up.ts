import type { WebClient } from '@slack/web-api'
import { classify, type Ids } from '../../core/gate.ts'
import { agentTag, type SlackMessage } from '../../core/slack-message.ts'
import { saidAlways, saidUnderCard } from '../../core/yes-words.ts'
import { tsAfter } from '../../core/thread-delta.ts'
import { ownerLines } from '../../core/messages.ts'
import { log } from '../../runtime/log.ts'
import type { Inbox, Saved } from '../../runtime/store.ts'

const HEARD_UP_TO = 'slack-heard-up-to'
const TICK_MS = 60_000
const SLEPT_MS = 3 * TICK_MS
const OVERLAP_MS = 5 * 60_000
const OLDEST_MS = 6 * 86_400_000
const ACT_WITHIN_MS = 60 * 60_000
const PAGE = 100
const DM_PAGES = 5
const DM_THREADS = 20
const LOOKUPS = 20
const LINKS = 20

type Options = {
  saved?: Saved; hub: Pick<Inbox, 'take' | 'has'>; bot: WebClient; user: WebClient; ids: Ids
  card(m: SlackMessage): string | undefined
  run(m: SlackMessage): Promise<void>
  notify(text: string): Promise<boolean>
}
type Found = { channel: string; ts: string; thread?: string; user?: string; link?: string; message?: SlackMessage }

const sourceOf = (f: Found) => `slack:${f.channel}:${f.ts}`
const msOf = (ts: string) => Number(ts) * 1000

function verdictOf(o: Options, m: SlackMessage): 'run' | 'tell' | 'skip' {
  const t = classify(m, o.ids, o.card(m))
  if (t.kind === 'drop') return 'skip'
  const reply = !!m.thread_ts && m.thread_ts !== m.ts
  const bare = (m.text ?? '').replace(agentTag(o.ids.bot, o.ids.name), '').trim()
  return t.kind !== 'task' || (reply && (saidUnderCard(bare) || saidAlways(bare))) ? 'tell' : 'run'
}

async function dmSince(o: Options, since: string): Promise<{ found: Found[]; more: boolean }> {
  const channel = o.ids.botDm
  const top: SlackMessage[] = []
  let cursor: string | undefined, pages = 0
  do {
    const r = await o.bot.conversations.history({ channel, limit: PAGE, ...(cursor && { cursor }) })
    top.push(...(r.messages ?? []) as SlackMessage[])
    cursor = r.response_metadata?.next_cursor || undefined
  } while (cursor && ++pages < DM_PAGES && tsAfter(top.at(-1)?.ts ?? '0', since))
  const threads = top.filter(m => tsAfter((m as { latest_reply?: string }).latest_reply ?? '0', since))
  const replies: SlackMessage[] = []
  for (const parent of threads.slice(0, DM_THREADS)) {
    const r = await o.bot.conversations.replies({ channel, ts: parent.ts, oldest: since, limit: PAGE })
    replies.push(...((r.messages ?? []) as SlackMessage[]).filter(m => m.ts !== parent.ts))
  }
  const found = [...top, ...replies].filter(m => m.user === o.ids.owner && tsAfter(m.ts, since)).map(m => ({ channel, ts: m.ts, user: m.user, message: { ...m, channel } }))
  return { found, more: threads.length > DM_THREADS || (!!cursor && tsAfter(top.at(-1)?.ts ?? '0', since)) }
}

async function mentionsSince(o: Options, since: string): Promise<{ found: Found[]; more: boolean }> {
  const r = await o.user.search.messages({ query: `<@${o.ids.bot}>`, sort: 'timestamp', sort_dir: 'desc', count: PAGE })
  const matches = r.messages?.matches ?? []
  const found = matches.flatMap(x => x.ts && x.channel?.id && x.user !== o.ids.bot && tsAfter(x.ts, since)
    ? [{ channel: x.channel.id, ts: x.ts, user: x.user, link: x.permalink, thread: /[?&]thread_ts=([\d.]+)/.exec(x.permalink ?? '')?.[1] }] : [])
  return { found, more: matches.length === PAGE && tsAfter(matches.at(-1)?.ts ?? '0', since) }
}

async function read(o: Options, f: Found): Promise<SlackMessage | undefined> {
  const r = await o.user.conversations.replies({ channel: f.channel, ts: f.thread ?? f.ts, oldest: f.ts, latest: f.ts, inclusive: true, limit: 2 })
  const m = (r.messages as SlackMessage[] | undefined)?.find(x => x.ts === f.ts)
  return m && { ...m, channel: f.channel }
}

async function linkOf(o: Options, f: Found): Promise<string> {
  return f.link ?? o.bot.chat.getPermalink({ channel: f.channel, message_ts: f.ts }).then(r => r.permalink ?? '', () => '')
}

async function sweep(o: Options, from: number) {
  const since = (Math.max(from, Date.now() - OLDEST_MS) / 1000).toFixed(6)
  const looked = await Promise.allSettled([dmSince(o, since), mentionsSince(o, since)])
  const got = looked.flatMap(r => r.status === 'fulfilled' ? [r.value] : [])
  const found = new Map(got.flatMap(g => g.found).reverse().map(f => [sourceOf(f), f]))
  const missed: Found[] = []
  let lookups = 0
  for (const f of [...found.values()].sort((a, b) => tsAfter(a.ts, b.ts) ? 1 : -1)) {
    if (o.hub.has(sourceOf(f))) continue
    const fresh = Date.now() - msOf(f.ts) <= ACT_WITHIN_MS
    const message = f.message ?? (fresh && lookups++ < LOOKUPS ? await read(o, f).catch(e => { log('slack catch-up could not read a message, so the owner gets its link', e?.data?.error ?? e); return undefined }) : undefined)
    const listed = f.user === o.ids.owner || o.ids.teammates.includes(f.user ?? '')
    const verdict = message ? verdictOf(o, message) : listed ? 'tell' : 'skip'
    if (verdict === 'run' && fresh) await o.run({ ...message!, caughtUp: true })
    else if (verdict !== 'skip') missed.push(f)
  }
  const more = from < Date.now() - OLDEST_MS || got.some(g => g.more)
  if (missed.length || more) {
    const links = await Promise.all(missed.slice(-LINKS).map(f => linkOf(o, f)))
    void o.notify(ownerLines.missedMessages(links.filter(Boolean), missed.length, more))
    for (const f of missed) o.hub.take(sourceOf(f), 'slack', null)
  }
  if (found.size) log(`slack catch-up: ${found.size} found, ${missed.length} left for the owner`)
  for (const r of looked) if (r.status === 'rejected') throw r.reason
}

export function startCatchUp(o: Options) {
  let up = false, checked = false, gap = 0, ticked = Date.now(), running: Promise<void> | undefined
  const saved = o.saved
  if (!saved) return { connected() {}, lost() {} }
  async function check(store: Saved) {
    const opened = gap, started = Date.now()
    const upTo = store.load(HEARD_UP_TO)
    if (typeof upTo === 'number') await sweep(o, upTo - OVERLAP_MS)
    if (opened !== gap) return
    checked = true
    store.save(HEARD_UP_TO, started)
  }
  const catchUp = () => void (running ??= check(saved).catch(e => log('slack catch-up failed', (e as { data?: { error?: string } }).data?.error ?? e)).finally(() => { running = undefined }))
  setInterval(() => {
    const now = Date.now()
    if (now - ticked > SLEPT_MS) { checked = false; gap++ }
    ticked = now
    if (!up) return
    if (!checked) return catchUp()
    saved.save(HEARD_UP_TO, now)
  }, TICK_MS).unref()
  return {
    connected() { up = true; catchUp() },
    lost() { up = false; checked = false; gap++ },
  }
}
