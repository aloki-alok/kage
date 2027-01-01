import { threadKind } from '../core/ledgers.ts'
import type { Query, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { log, logKey } from './log.ts'
import { channelTag, type Inbox } from './sdk-inbox.ts'
import { lowest, lowestSender, OWNER_AGAIN, senderOf } from '../core/gate.ts'
import type { Limit } from './limit-pause.ts'
import type { Task } from '../core/task.ts'
import type { ToSession } from './protocol.ts'
import { denyAll, senderNow } from './sdk-permissions.ts'
import type { Hub, Session } from './sdk-sessions.ts'
import { causeOfError, type RunnerCause } from '../core/runner-health.ts'
import { silentOnPurpose, type Cut, type Unreplied } from '../core/unfinished.ts'
import { markReached, mayRerun } from '../core/rerun.ts'
import { endTurn, letGo, nowRunning } from '../core/background-work.ts'
import { turnOutcome, type TurnFacts } from '../core/events.ts'
import { answersInThread } from '../core/blocks.ts'
import { toolsThat } from '../core/tool-table.ts'

export type Live = {
  key: string; s: Session; q: Query; inbox: Inbox; full: boolean; resumed: boolean
  sawState: boolean; unseen: boolean
  send: (m: ToSession) => void; connect: () => void; reopen: (carried: SDKUserMessage[]) => void
}
type Turn = { blocked: boolean; posting: Map<string, { settles: boolean }>; spoke?: true; heard?: true; answered: WeakSet<Task>; settled: WeakSet<Task>; cause?: RunnerCause; offline?: boolean; started?: string; limit?: Limit['kind']; resetsAt?: number; window?: string; apiError?: string; compactions: number; compactFailed?: boolean; ran?: true }

export const HOOK_ENDINGS = ['blocked_by_hook', 'stopped_by_hook', 'dropped_by_hook', 'not_passed_on', 'no_verdict']
const MAX_EXITS = 5
const ownerAgain = (t: Task): Task => ({ ...t, content: `${OWNER_AGAIN}\n${t.content}` })
const limitNote = (t: Turn): Limit => ({ kind: t.limit!, ...(t.limit === 'rate_limit' && t.resetsAt && { until: t.resetsAt }), ...(t.limit === 'rate_limit' && t.window && { window: t.window }) })

function sendAgain(live: Live) {
  if (live.unseen && live.s.turn.length) return
  live.unseen = false
  for (const t of live.s.held.splice(0)) live.send(t)
  for (const t of live.s.again.splice(0)) live.send(ownerAgain(t))
}

export async function follow(h: Hub, live: Live) {
  const t: Turn = { blocked: false, posting: new Map(), answered: new WeakSet(), settled: new WeakSet(), compactions: 0 }
  try {
    for await (const m of live.q as AsyncIterable<SDKMessage>) {
      live.s.last = Date.now()
      onBeat(live, m)
      live.connect()
      onState(h, live, t, m)
      onStop(h, live, t, m)
      onLimit(t, m)
      onRefused(h, t, m)
      onSteps(h, live, m)
      onFirstOutput(live, t, m)
      onPost(h, t, m)
      if (m.type === 'result') onResult(h, live, t, m)
    }
  } catch (e) {
    log('session ended', logKey(live.key), e)
    if (!live.s.stopped) h.o.onRun?.({ kind: 'crashed', at: Date.now(), detail: String((e as Error)?.message ?? e) })
  }
  afterEnd(h, live, t)
}

const NOT_PROGRESS = new Set(['command_lifecycle', 'tool_progress'])

function onBeat({ s }: Live, m: SDKMessage) {
  if (NOT_PROGRESS.has(m.type)) return
  s.beat++
  if (m.type === 'assistant' || m.type === 'result') forgetWaits(s)
  if (m.type !== 'system') return
  if (m.subtype === 'status') s.compacting = m.status === 'compacting'
  if (m.subtype === 'compact_boundary') s.compacting = false
  if (m.subtype === 'api_retry' && m.usage_limit) s.limitUntil = Date.now() + m.retry_delay_ms
}

function forgetWaits(s: Session) {
  s.compacting = false
  s.limitUntil = undefined
}

function onFirstOutput({ key, s, resumed }: Live, t: Turn, m: SDKMessage) {
  if (!s.asked || m.type !== 'assistant' || m.parent_tool_use_id || m.error) return
  log('first output', logKey(key), `${Date.now() - s.asked} ms, ${startOf(t, resumed)} session`)
  s.asked = undefined
}

const startOf = (t: Turn, resumed: boolean) => t.ran ? 'warm' : resumed ? 'resumed' : 'new'

const runsAgain = (s: Session, t: Task) => s.sender !== 'owner' && senderOf(t) === 'owner'
function tellReached(o: Hub['o'], s: Session, marked: Task[]) {
  if (!marked.length) return
  o.onReached?.(marked)
  o.hub().read(marked.filter(t => !runsAgain(s, t)))
}

function onSteps({ o }: Hub, { key, s }: Live, m: SDKMessage) {
  if ((m.type !== 'assistant' && m.type !== 'user') || !Array.isArray(m.message.content)) return
  if (m.type === 'assistant' && !m.parent_tool_use_id && !m.error) tellReached(o, s, markReached(s.turn, m.message.content.some(b => b.type === 'tool_use') ? 'tools' : 'claude'))
  for (const b of m.message.content) {
    if (b.type === 'tool_use') s.tools.add(b.id)
    if (b.type === 'tool_result') { s.tools.delete(b.tool_use_id); o.steps?.ended(key, b.tool_use_id) }
  }
}

const POSTS = new RegExp(`^mcp__.+__(${toolsThat(r => !!r.posts).join('|')}|\\w*send_message|\\w*add_reaction)$`)

function repliesOrTellsOwner(tool: string, input: unknown, ownerIds: readonly string[]): boolean {
  const { to, channel_id, stop } = (input ?? {}) as { to?: string; channel_id?: string; stop?: boolean }
  return /__(reply|message_people)$/.test(tool) || /__take_over_chat$/.test(tool) && !stop || ownerIds.some(id => id === to || id === channel_id)
}

function onPost({ o }: Hub, t: Turn, m: SDKMessage) {
  if ((m.type !== 'assistant' && m.type !== 'user') || !Array.isArray(m.message.content)) return
  for (const b of m.message.content) {
    if (b.type === 'tool_use' && POSTS.test(b.name)) t.posting.set(b.id, { settles: repliesOrTellsOwner(b.name, b.input, o.ownerIds ?? []) })
    if (b.type !== 'tool_result') continue
    const tool = t.posting.get(b.tool_use_id)
    t.posting.delete(b.tool_use_id)
    if (!tool || b.is_error) continue
    t.spoke = true
    if (tool.settles) t.heard = true
  }
}

function taken(o: Hub['o'], s: Session, x: Session['turn'][number]) {
  x.waits = false
  if (!x.mid) return
  x.begun = true
  tellReached(o, s, markReached([x], 'claude'))
}

function onState({ o }: Hub, live: Live, t: Turn, m: SDKMessage) {
  const { s } = live
  if (m.type === 'system' && m.subtype === 'compact_boundary') t.compactions++
  if (m.type === 'system' && m.subtype === 'status' && m.compact_result === 'failed') t.compactFailed = true
  if (m.type === 'system' && m.subtype === 'background_tasks_changed') nowRunning(s.work, m.tasks.filter(x => !x.ambient).map(x => x.task_id), s.last)
  if (m.type === 'system' && m.subtype === 'session_state_changed') { live.sawState = true; if (m.state === 'idle') { for (const x of s.turn) x.mid = false; s.endedBy = undefined } s.state = m.state; if (m.state === 'running') live.unseen = false; if (m.state === 'idle') sendAgain(live) }
  const life = m as { type: string; command_uuid?: string; state?: string }; if (life.type === 'command_lifecycle' && life.state === 'completed') for (const x of s.turn) if (x.uuid === life.command_uuid) x.read = true
  if (life.type === 'command_lifecycle' && life.state === 'started') for (const x of s.turn) if (x.uuid === life.command_uuid) taken(o, s, x)
  if (life.type === 'command_lifecycle') t.started = life.state === 'started' ? life.command_uuid : life.command_uuid === t.started ? undefined : t.started
}

function onStop({ o }: Hub, { key, s }: Live, t: Turn, m: SDKMessage) {
  const refused = (m.type === 'system' && m.subtype === 'model_refusal_no_fallback') || (m.type === 'assistant' && !m.parent_tool_use_id && m.message.stop_reason === 'refusal')
  if (refused && !t.blocked) {
    t.blocked = s.blocked = true
    o.onBlocked?.(key, s.turn.map(x => x.task), (m.type === 'system' && m.subtype === 'model_refusal_no_fallback' && m.api_refusal_category) || null)
  }
  const ended = m.type === 'system' && (m as { prompt_submit_outcome?: { kind: string; reason?: string; prompt_kept?: boolean } }).prompt_submit_outcome
  if (ended && HOOK_ENDINGS.includes(ended.kind) && !ended.prompt_kept) {
    const hit = s.turn.filter(x => x.uuid === t.started)
    o.onDropped?.(key, (hit.length ? hit : s.turn).map(x => x.task), ended.reason ?? '', ended.kind)
    t.started = undefined
    if (hit.length) {
      s.turn = s.turn.filter(x => !hit.includes(x))
      if (s.turn.length) s.sender = lowestSender(s.turn.map(x => x.task))
      o.onTurn?.(key, hit.map(x => x.task), undefined, true)
      tellEnded(o, hit.map(x => x.task))
    }
  }
}

function onRefused({ o }: Hub, t: Turn, m: SDKMessage) {
  if (m.type !== 'assistant' || m.parent_tool_use_id) return
  t.cause = causeOfError(m.error, o.ownToken?.())
  t.apiError = m.error
  t.offline = m.error === 'server_error'
  if (t.cause) o.onRun?.({ kind: 'refused', at: Date.now(), code: m.error! })
}

function onLimit(t: Turn, m: SDKMessage) {
  if (m.type === 'rate_limit_event' && m.rate_limit_info.status === 'rejected') ({ rateLimitType: t.window } = m.rate_limit_info, t.resetsAt = m.rate_limit_info.resetsAt && (m.rate_limit_info.resetsAt < 1e12 ? m.rate_limit_info.resetsAt * 1000 : m.rate_limit_info.resetsAt))
  if (m.type === 'assistant' && !m.parent_tool_use_id) t.limit = m.error === 'rate_limit' || m.error === 'overloaded' ? m.error : undefined
  if (m.type === 'result' && m.is_error && !t.limit) {
    const status = 'api_error_status' in m ? m.api_error_status : undefined
    t.limit = status === 429 ? 'rate_limit' : status === 529 ? 'overloaded' : undefined
  }
}

function turnModel({ spent }: Hub, live: Live, used: Record<string, { costUSD: number }> | undefined) {
  if (!used) return {}
  const before = spent.get(live.s.id), now = Object.fromEntries(Object.entries(used).map(([m, u]) => [m, u.costUSD]))
  spent.set(live.s.id, now)
  if (!before && live.resumed) return {}
  const [top] = Object.entries(now).map(([m, usd]) => [m, usd - (before?.[m] ?? 0)] as const).filter(([, grew]) => grew > 0).sort((a, b) => b[1] - a[1])
  return top ? { model: top[0] } : {}
}

function tellFailed(o: Hub['o'], key: string, t: Turn, done: Task[], waited: Task[]) {
  const lost = t.offline && o.onLost ? done.filter(mayRerun) : []
  if (lost.length) o.onLost!(key, lost)
  tellCut(o, [...done.filter(x => !lost.includes(x)), ...waited], 'failed', t.cause)
}

export function tellEnded(o: Hub['o'], tasks: Task[], unsaid?: string, unreplied?: Unreplied, dropped?: Task[]) { if (tasks.length) o.onEnded?.(tasks, unsaid, unreplied?.tasks.length ? unreplied : undefined, dropped) }
export function tellCut(o: Hub['o'], tasks: Task[], why: Cut, cause?: RunnerCause) { if (tasks.length) o.onCut?.(tasks, why, cause) }

function saidNothing({ work, turn }: Session, t: Turn, m: Extract<SDKMessage, { type: 'result' }>) {
  if (t.spoke || m.subtype !== 'success' || silentOnPurpose(m.result ?? '')) return false
  if (work.running.some(id => !work.before.includes(id))) return false
  const done = turn.filter(x => !x.mid || x.read).map(x => x.task)
  const due = [...done, ...work.waiting.filter(x => !x.on.some(id => work.running.includes(id))).map(x => x.task)]
  return due.some(x => !!x.origin.ts && !x.scheduled && !x.job && !t.answered.has(x) && answersInThread(x))
}

function turnFacts(live: Live, t: Turn, m: Extract<SDKMessage, { type: 'result' }>, stopped: boolean): TurnFacts {
  const outcome = turnOutcome({
    stopped, failed: m.is_error, refused: t.blocked, limit: t.limit, apiError: t.apiError, compactFailed: t.compactFailed,
    status: 'api_error_status' in m ? m.api_error_status : undefined, terminal: m.terminal_reason, unposted: saidNothing(live.s, t, m),
  })
  return { outcome, start: startOf(t, live.resumed), compactions: t.compactions }
}

function onResult(h: Hub, live: Live, t: Turn, m: Extract<SDKMessage, { type: 'result' }>) {
  const { key, s } = live, { o } = h
  o.steps?.ended(key)
  s.tools.clear()
  s.asked = undefined
  s.blocked = false
  s.exits = 0
  const endedBy = m.is_error ? s.endedBy : undefined
  s.endedBy = undefined
  if (endedBy) t.limit = undefined
  if (!m.is_error) o.onRun?.({ kind: 'answered', at: Date.now() })
  o.onResult?.(key, m.total_cost_usd, live.resumed, !!t.limit, m.is_error && !endedBy ? m.subtype : undefined, m.usage && { input: m.usage.input_tokens, cacheWrite: m.usage.cache_creation_input_tokens ?? 0, cacheRead: m.usage.cache_read_input_tokens ?? 0, output: m.usage.output_tokens, who: threadKind(key, senderNow(o, s)), ...turnModel(h, live, m.modelUsage) }, turnFacts(live, t, m, !!endedBy))
  if (endedBy) {
    t.blocked = false
    stopEnded(o, live, endedBy)
  } else if (t.limit) {
    const tasks = [...s.turn.map(x => x.task), ...s.held.splice(0)]
    s.turn = []
    t.blocked = false
    o.onTurn?.(key, tasks, limitNote(t))
    t.limit = t.window = t.resetsAt = undefined
  } else {
    const failed = m.is_error && !t.blocked
    t.blocked = false
    const again = s.sender === 'owner' ? [] : s.turn.filter(x => (!x.mid || x.read) && senderOf(x.task) === 'owner').map(x => x.task)
    s.again.push(...again)
    const done = s.turn.filter(x => (!x.mid || x.read) && !again.includes(x.task)).map(x => x.task)
    keepUnread(live)
    const check = done.length === 1 ? done[0] : undefined
    if (check?.checkAt && check.job && check.meta.channel === 'mac' && !m.is_error && m.subtype === 'success' && m.result?.trim()) o.onCheckAnswer?.(key, check.job, check.checkAt)
    if (done.length) o.onTurn?.(key, done, undefined, true)
    if (t.spoke) for (const x of done) t.answered.add(x)
    if (t.heard) for (const x of done) t.settled.add(x)
    const over = endTurn(s.work, failed ? [] : done), unposted = !t.spoke && over.some(x => !t.answered.has(x))
    if (failed) tellFailed(o, key, t, done, over)
    else tellEnded(o, over, m.subtype === 'success' && m.result?.trim() && unposted && !silentOnPurpose(m.result) ? key : undefined, m.subtype === 'success' && !m.is_error && !t.heard ? { tasks: over.filter(x => !t.settled.has(x)), wrote: m.result ?? '' } : undefined, t.spoke || m.is_error ? [] : over.filter(x => x.handover?.back && !t.answered.has(x)))
  }
  t.cause = t.spoke = t.heard = t.offline = t.apiError = t.compactFailed = undefined
  t.compactions = 0
  t.ran = true
  if (!live.sawState) { s.state = 'idle'; sendAgain(live) }
}

function keepUnread({ s, full }: Live) {
  s.turn = s.turn.filter(x => x.mid && !x.read).map(x => ({ ...x, mid: false, waits: true }))
  const leftover = s.turn.length ? lowestSender(s.turn.map(x => x.task)) : undefined
  if (leftover) s.sender = full || !s.sender ? leftover : lowest([s.sender, leftover])
}

function stopEnded(o: Hub['o'], live: Live, by: string) {
  const { key, s } = live
  const read = s.turn.filter(x => !x.mid || x.read).map(x => x.task)
  const owners = read.filter(x => senderOf(x) === 'owner'), ran = read.filter(x => !owners.includes(x))
  s.again.push(...owners)
  keepUnread(live)
  if (ran.length) o.onTurn?.(key, ran, undefined, true)
  const theirs = ran.filter(x => x.from === by)
  tellCut(o, [...theirs, ...letGo(s.work)], 'stopped')
  tellCut(o, ran.filter(x => !theirs.includes(x)), 'failed')
}

function cutRead(o: Hub['o'], key: string, s: Session, t: Turn, queued: SDKUserMessage[]): SDKUserMessage[] {
  const gone = s.turn.filter(x => !queued.some(q => q.uuid === x.uuid))
  const read = gone.filter(x => x.uuid === t.started || x.read || x.begun || (!x.mid && !x.waits))
  s.turn = s.turn.filter(x => !read.includes(x))
  const tasks = read.map(x => x.task)
  if (tasks.length) o.onExit?.(key)
  const again = o.onRerun && !t.cause && !s.blocked ? tasks.filter(mayRerun) : []
  const behind = again.length ? gone.filter(x => !read.includes(x)) : []
  s.turn = s.turn.filter(x => !behind.includes(x))
  if (again.length) o.onRerun!(key, again, behind.map(x => x.task))
  tellCut(o, tasks.filter(x => !again.includes(x)), 'failed', t.cause)
  return [...gone.filter(x => s.turn.includes(x)).map(x => x.said), ...queued]
}

function giveUp(o: Hub['o'], key: string, s: Session) {
  log('session given up on', logKey(key), `${MAX_EXITS} exits in a row with no answer`)
  o.onExit?.(key)
  const open = [...s.turn.splice(0).map(x => x.task), ...s.held.splice(0), ...s.again.splice(0), ...letGo(s.work)]
  if (open.length) o.onTurn?.(key, open)
  tellCut(o, [...open, ...o.hub().end(key).filter(m => m.type === 'task')], 'failed', 'crashed')
}

function afterEnd({ o }: Hub, live: Live, t: Turn) {
  const { key, s } = live
  if (t.limit && (s.turn.length || s.held.length)) o.onTurn?.(key, [...s.turn.splice(0).map(x => x.task), ...s.held.splice(0)], limitNote(t))
  denyAll(s)
  o.steps?.ended(key)
  s.tools.clear()
  forgetWaits(s)
  s.state = 'idle'
  s.endedBy = undefined
  if (s.stopped) return
  s.exits = s.carry.length ? s.exits : (s.exits ?? 0) + 1
  if (s.exits === MAX_EXITS) return giveUp(o, key, s)
  tellCut(o, letGo(s.work), 'left')
  const lost = s.turn.filter(x => x.task.handoff || x.task.handover)
  if (lost.length) { s.turn = s.turn.filter(x => !lost.includes(x)); o.onTurn?.(key, lost.map(x => x.task)) }
  o.hub().disconnect(key, live.send)
  const gone = new Set(lost.map(x => channelTag(x.task)))
  const queued = [...live.inbox.drain(), ...s.carry.splice(0)].filter(u => !gone.has(u.message.content as string))
  const unread = cutRead(o, key, s, t, queued)
  setTimeout(() => { if (s.stopped) return; live.reopen(unread); for (const m of s.held.splice(0)) s.run!.send(m); if (s.turn.every(x => senderOf(x.task) === 'owner')) for (const a of s.again.splice(0)) s.run!.send(ownerAgain(a)) }, s.ownerTools && !live.full ? 0 : o.restartMs ?? 3000)
}
