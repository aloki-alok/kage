import { classify } from '../../core/gate.ts'
import { agentTag, SIDE_RE, type SlackMessage } from '../../core/slack-message.ts'
import { saidAlways, saidUnderCard } from '../../core/yes-words.ts'
import { tsAfter } from '../../core/thread-delta.ts'
import { ownerLines } from '../../core/messages.ts'
import { ACT_WITHIN_MS, OWNER_DM_WITHIN_MS } from '../../core/task.ts'
import { log } from '../../runtime/log.ts'
import type { Inbox, Saved } from '../../runtime/store.ts'
import { dmSince, tagsSince, NEEDS_PERSON, slackCode, sourceOf, type Found, type Read, type Reader } from './missed-read.ts'

const TICK_MS = 60_000
const SLEPT_MS = 3 * TICK_MS
const OVERLAP_MS = 5 * 60_000
const OLDEST_MS = 6 * 86_400_000
const LONGEST_BACKOFF_MS = 60 * 60_000
const LINKS = 20
const STOP = /^stop(?: now)?[\s.!]*$/i
const COMMAND = /^(?:stop(?: now)?|status)[\s.!]*$/i

type Options = Reader & {
  saved?: Saved; hub: Reader['hub'] & Pick<Inbox, 'take'> & { ownerAnswered?(chat: string, thread: string): void }
  card(m: SlackMessage): string | undefined
  run(m: SlackMessage): Promise<void>
  notify(text: string): Promise<boolean>
}
type Source = { name: string; what: string; read(o: Reader, since: string): Promise<Read>; checked: boolean; failures: number; retryAt: number }

const markOf = (s: Source) => `slack-heard-up-to:${s.name}`
const toldBlocked = (s: Source) => `slack-catch-up-blocked:${s.name}`
const toldPartial = (s: Source) => `slack-catch-up-partial:${s.name}`

const bareText = (o: Options, m: SlackMessage) => (m.text ?? '').replace(agentTag(o.ids.bot, o.ids.name), '').trim().replace(SIDE_RE, '').replace(/^[,:\s]+/, '')

function verdictOf(o: Options, m: SlackMessage): 'run' | 'tell' | 'skip' {
  const t = classify(m, o.ids, o.card(m))
  if (t.kind === 'drop') return 'skip'
  const bare = bareText(o, m)
  return t.kind !== 'task' || COMMAND.test(bare) || saidUnderCard(bare) || saidAlways(bare) ? 'tell' : 'run'
}

const linkOf = (o: Options, f: Found): Promise<string> => f.link ? Promise.resolve(f.link)
  : o.bot.chat.getPermalink({ channel: f.message.channel, message_ts: f.message.ts }).then(r => r.permalink ?? '', e => { log('slack catch-up got no link for a message', slackCode(e) ?? e); return '' })

const actWithin = (o: Options, m: SlackMessage) => m.channel === o.ids.botDm && m.user === o.ids.owner ? OWNER_DM_WITHIN_MS : ACT_WITHIN_MS

async function act(o: Options, found: Found[]): Promise<Found[]> {
  const once = new Map(found.toReversed().map(f => [sourceOf(f.message), f]))
  const missed: Found[] = []
  const stops = [...once.values()].map(f => f.message).filter(m => m.user === o.ids.owner && STOP.test(bareText(o, m)))
  const stopped = (m: SlackMessage) => stops.some(s => s.channel === m.channel && m.user === s.user && tsAfter(s.ts, m.ts))
  for (const f of [...once.values()].sort((a, b) => tsAfter(a.message.ts, b.message.ts) ? 1 : -1)) {
    if (o.hub.has(sourceOf(f.message))) continue
    const verdict = f.unread ? 'tell' : verdictOf(o, f.message)
    if (verdict === 'skip') continue
    if (verdict === 'run' && !f.answered && !stopped(f.message) && Date.now() - Number(f.message.ts) * 1000 <= actWithin(o, f.message)) await o.run({ ...f.message, caughtUp: true })
    else missed.push(f)
  }
  if (once.size) log(`slack catch-up: ${once.size} found, ${missed.length} left for the owner`)
  return missed
}

async function tell(o: Options, store: Saved, missed: Found[], partial: Source[]) {
  const unsaid = partial.filter(s => !store.load(toldPartial(s)))
  if (!missed.length && !unsaid.length) return
  for (let i = 0; i < Math.max(missed.length, 1); i += LINKS) {
    const some = missed.slice(i, i + LINKS), links = await Promise.all(some.map(f => linkOf(o, f)))
    void o.notify(ownerLines.missedMessages(links.filter(Boolean), some.length, !!unsaid.length && i + LINKS >= missed.length))
  }
  for (const { message: m } of missed) if (m.user === o.ids.owner && m.thread_ts && m.thread_ts !== m.ts) o.hub.ownerAnswered?.(m.channel, m.thread_ts)
  for (const s of unsaid) store.save(toldPartial(s), true)
  for (const f of missed) o.hub.take(sourceOf(f.message), 'slack', null)
}

function failed(o: Options, store: Saved, s: Source, e: unknown) {
  const code = slackCode(e)
  log(`slack catch-up could not read ${s.what}`, code ?? e)
  s.retryAt = Date.now() + Math.min(TICK_MS * 2 ** s.failures++, LONGEST_BACKOFF_MS)
  if (!code || !NEEDS_PERSON.has(code) || store.load(toldBlocked(s))) return
  void o.notify(ownerLines.catchUpBlocked(s.what, code))
  store.save(toldBlocked(s), true)
}

async function sweep(o: Options, store: Saved, due: Source[], sameGap: () => boolean) {
  const started = Date.now()
  const reads = await Promise.all(due.map(async source => {
    const mark = store.load(markOf(source))
    if (typeof mark !== 'number') return { source, found: [], partial: false }
    const from = mark - OVERLAP_MS, oldest = started - OLDEST_MS
    try {
      const r = await source.read(o, (Math.max(from, oldest) / 1000).toFixed(6))
      return { source, found: r.found, partial: r.more || from < oldest }
    } catch (error) { return { source, found: [], partial: false, error } }
  }))
  await tell(o, store, await act(o, reads.flatMap(r => r.found)), reads.filter(r => r.partial).map(r => r.source))
  for (const r of reads) {
    if ('error' in r) { failed(o, store, r.source, r.error); continue }
    r.source.failures = 0
    store.save(toldBlocked(r.source), false)
    if (!r.partial) store.save(toldPartial(r.source), false)
    store.save(markOf(r.source), started)
    r.source.checked = sameGap()
  }
}

export function startCatchUp(o: Options) {
  const saved = o.saved
  if (!saved) return { connected() {}, lost() {} }
  const source = (name: string, what: string, read: Source['read']): Source => ({ name, what, read, checked: false, failures: 0, retryAt: 0 })
  const sources = [source('dm', 'the DM with me', dmSince), source('tags', 'tags of me', tagsSince)]
  let up = false, running = false, gap = 0, ticked = Date.now(), started = -Infinity, later: NodeJS.Timeout | undefined
  const reopen = () => { gap++; for (const s of sources) s.checked = false }
  function catchUp(store: Saved) {
    const due = sources.filter(s => !s.checked && s.retryAt <= Date.now())
    if (!up || running || later || !due.length) return
    const wait = Math.min(started + TICK_MS - Date.now(), TICK_MS)
    if (wait > 0) { later = setTimeout(() => { later = undefined; catchUp(store) }, wait); later.unref(); return }
    const opened = gap
    started = Date.now()
    running = true
    void sweep(o, store, due, () => opened === gap).catch(e => log('slack catch-up failed', slackCode(e) ?? e)).finally(() => { running = false; catchUp(store) })
  }
  setInterval(() => {
    const now = Date.now()
    if (now - ticked > SLEPT_MS) reopen()
    ticked = now
    if (!up) return
    for (const s of sources) if (s.checked) saved.save(markOf(s), now)
    catchUp(saved)
  }, TICK_MS).unref()
  return {
    connected() { up = true; reopen(); catchUp(saved) },
    lost() { up = false; reopen() },
  }
}
