import { starterOf } from '../core/coding-agents.ts'
import type { Tokens } from '../core/ledgers.ts'
import type { TurnFacts } from '../core/events.ts'
import type { ownFactSessions } from './own-fact-sessions.ts'
import { onlyTheseRules, type OwnerLimits } from './owner-limits.ts'
import { loadOptions, VOICE_READS_LINE } from './slack-read-tools.ts'
import type { createSdkMcpServer, EffortLevel, Options, Query, SDKUserMessage, Settings, tool } from '@anthropic-ai/claude-agent-sdk'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { log, logKey } from './log.ts'
import { makeInbox, userMessage, type Inbox } from './sdk-inbox.ts'
import { ownerOnlyTool } from '../core/guards.ts'
import { allAskedBy, asksForOthers, lowest, lowestSender, OWNER_MID_TURN, senderOf, type Sender } from '../core/gate.ts'
import { certFileEnv, protectConfig } from './path-guards.ts'
import { grantServers, laneOptions, shellGrant } from '../core/kagelets/kagelet.ts'
import { keepOwn, ownOf, ask, canUse, denyAll, preToolUse } from './sdk-permissions.ts'
import { follow, tellCut, tellEnded, type Live } from './sdk-stream.ts'
import type { Cut, Unreplied } from '../core/unfinished.ts'
import type { RunnerCause } from '../core/runner-health.ts'
import { inBackground, letGo, noWork, ownedByNone, wakesAWaiter, type Work } from '../core/background-work.ts'
import type { Dispatcher } from '../core/sessions.ts'
import type { Runner } from '../core/runners.ts'
import { unreadIn } from './sdk-unread.ts'
import type { sessionTools } from './kage-tools.ts'
import type { deferredApprovals, liveApprovals } from './deferred-approvals.ts'
import type { Review } from './kagelets/review.ts'
import type { Limit } from './limit-pause.ts'
import type { Task } from '../core/task.ts'
import type { WatchedTurn } from '../core/quiet-turns.ts'
import { MODELS } from '../core/config.ts'
import type { ChannelReply, ToSession } from './protocol.ts'
import type { RunnerEvent } from '../core/runner-health.ts'

type Kage = ReturnType<typeof sessionTools>
export type Sdk = {
  query: (p: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => Query
  createSdkMcpServer: typeof createSdkMcpServer
  tool: typeof tool
}
type Pick = { model?: string; effort?: EffortLevel }
export type Lean = { model?: string; effort?: string; mcp: Record<string, unknown>; permissions?: Record<string, unknown> }
export type Session = {
  id: string
  kage: Kage
  sender?: Sender
  folders?: Set<string>; past?: Set<string>
  turn: { task: Task; mid: boolean; uuid: string; said: SDKUserMessage; read?: boolean; waits?: boolean; late?: boolean; begun?: boolean }[]
  state: 'idle' | 'running' | 'requires_action'
  last: number; beat: number; tools: Set<string>; compacting?: boolean; limitUntil?: number
  allHere?: boolean; ownFacts?: boolean; limits?: OwnerLimits | undefined; stopped: boolean; blocked?: boolean; exits?: number; endedBy?: string
  run?: { q: Query; inbox: Inbox; send: (m: ToSession) => void; started: number }
  asks: Map<string, (b: 'allow' | 'deny') => void>
  asked?: number | undefined
  others?: true; ownerTools: boolean; ownerThread: boolean; connectors?: true; carry: SDKUserMessage[]; again: Task[]; held: Task[]; work: Work<Task>
}

const readBy = (s: Session) => [...s.work.waiting, ...s.turn.filter(x => !x.mid || x.read)].map(x => x.task)

export type SdkOptions = {
  sdk: Sdk
  hub: () => Dispatcher<ToSession>
  tools: (key: string, send: (m: ChannelReply) => void, approve: (tool: string, description: string, input: Record<string, unknown>) => Promise<boolean>, turn: () => Task[]) => Kage
  hasTranscript: (id: string) => boolean; project?: string
  trustedNow?: (person: string) => boolean
  toHub: (key: string, m: ChannelReply, read: Task[]) => void
  ownerIds?: readonly string[]
  options: Options
  ownerMemory: string; ownMemory?: string; sharedTools?: readonly string[]
  readToken?: string
  codeDir: string; sandbox?: (ownerThread: boolean) => boolean; commandOutput?: () => number | undefined; compactTokens?: () => number | undefined
  envFile: string
  onStart?: () => void; onMcp?: (q: Query) => void
  onRun?: (e: RunnerEvent) => void; ownToken?: () => boolean
  onCheckAnswer?: (key: string, job: string, at: number) => void
  onResult?: (key: string, totalUsd: number, resumed: boolean, limited: boolean, error?: string, tokens?: Tokens, turn?: TurnFacts) => void
  onBlocked?: (key: string, turn: Task[], category: string | null) => void
  onDropped?: (key: string, turn: Task[], reason: string, kind: string) => void
  onTurn?: (key: string, tasks: Task[], limit?: Limit, done?: true) => void
  onEnded?: (tasks: Task[], unsaid?: string, unreplied?: Unreplied, dropped?: Task[]) => void
  onLost?: (key: string, tasks: Task[]) => void
  onRerun?: (key: string, cut: Task[], unread: Task[]) => void
  onExit?: (key: string) => void
  onCut?: (tasks: Task[], why: Cut, cause?: RunnerCause) => void
  grantOf?: (key: string) => string[] | undefined; ownFactsOnly: (key: string) => boolean; handedOnly: (key: string) => boolean; ownFactSessions: Omit<ReturnType<typeof ownFactSessions>, 'held'>; allowOf?: (key: string) => string[]; reviewHeld?: (key: string, command: string) => Promise<Review>
  onTool?: (key: string, tool: string, refused?: string) => void
  budgetOf?: (key: string) => number | undefined
  modelOf?: (key: string) => string | undefined
  ssm?: { sock: string; shim: string; issue: (key: string, ownerSession: boolean) => string | undefined; drop: (key: string) => void }
  onReached?: (tasks: Task[]) => void; silent?: (key: string) => boolean
  steps?: { started: (key: string, id: string, command: string, who: string | undefined, background?: boolean) => void; ended: (key: string, id?: string) => void }
  deferred?: ReturnType<typeof deferredApprovals>
  live?: ReturnType<typeof liveApprovals>
  keys?: { sock: string; issue: (key: string, ownerSession: boolean) => string | undefined; drop: (key: string) => void }
  restartMs?: number
  lean?: (ownFacts?: boolean) => Lean | undefined; ownerLimits: () => OwnerLimits
}
export type Hub = { o: SdkOptions; sessions: Map<string, Session>; picks: Map<string, Pick>; spent: Map<string, Record<string, number>> }

const stopSignalOf = (extra: unknown) => typeof extra === 'object' && extra && 'signal' in extra && extra.signal instanceof AbortSignal ? extra.signal : undefined

function kageServer({ o, picks }: Hub, key: string, s: Session, full: boolean, voice: boolean, q: () => Query) {
  const posts = !o.handedOnly(key)
  return o.sdk.createSdkMcpServer({
    name: 'kage',
    tools: [...s.kage.tools.filter(t => full || !ownerOnlyTool(`mcp__kage__${t.name}`)).map(t => o.sdk.tool(t.name, t.description, t.shape, async (args, extra) => {
      const r = await t.run(args, stopSignalOf(extra))
      return { isError: r.isError, content: [{ type: 'text' as const, text: r.text }] }
    }, loadOptions(voice, posts, t.name))), o.sdk.tool('set_model', SET_MODEL, {
      model: z.enum([...MODELS, 'default']).optional(),
      effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max', 'default']).optional().describe('reasoning effort; maximum or ultra means max'),
    }, async a => {
      const pick: Pick = { ...picks.get(key) }
      if (a.model) {
        await q().setModel(a.model === 'default' ? undefined : a.model)
        if (a.model === 'default') delete pick.model; else pick.model = a.model
      }
      if (a.effort) {
        await q().applyFlagSettings({ effortLevel: a.effort === 'default' ? null : a.effort })
        if (a.effort === 'default') delete pick.effort; else pick.effort = a.effort
      }
      picks.set(key, { ...pick })
      log('set_model', logKey(key), s.sender, pick.model ?? 'default', pick.effort ?? 'default')
      return { content: [{ type: 'text' as const, text: `This thread now runs on ${pick.model ?? 'the default model'} at ${pick.effort ?? 'default'} effort.` }] }
    })],
  })
}

function queryOptions(h: Hub, key: string, s: Session, full: boolean, resumed: boolean, server: ReturnType<Sdk['createSdkMcpServer']>): Options {
  const { o, picks } = h
  const { KAGE_THREAD: _, ...env } = process.env
  const outputChars = String(o.commandOutput?.() ?? 3000)
  const longOutput = outputChars !== '0' && !env.CLAUDE_CODE_SHELL_PREFIX && { CLAUDE_CODE_SHELL_PREFIX: `${o.codeDir}/src/runtime/long-output.sh`, KAGE_OUTPUT_CHARS: outputChars }
  const compactAt = String(o.compactTokens?.() ?? 200_000)
  const compactWindow = compactAt !== '0' && !env.CLAUDE_CODE_AUTO_COMPACT_WINDOW && { CLAUDE_CODE_AUTO_COMPACT_WINDOW: compactAt }
  const budget = o.budgetOf?.(key)
  const grant = o.grantOf?.(key)
  const { ownFacts } = s
  const owners = ownFacts || (!full && !s.connectors) ? o.lean?.(ownFacts) : undefined
  const limits = s.limits?.[full || s.connectors || !o.lean?.() ? 'all' : 'folder']
  const walled = protectConfig(o.envFile, o.codeDir, undefined, shellGrant(grant) ? 'kagelet' : o.sandbox?.(s.ownerThread) === true, s.ownerThread ? undefined : { ...ownOf(key, s), project: o.project })
  const ssmToken = grant ? undefined : o.ssm?.issue(key, s.ownerThread)
  const keysToken = grant ? undefined : o.keys?.issue(key, s.ownerThread)
  const read = s.ownerThread && !grant && o.readToken ? { KAGE_READ_TOKEN: o.readToken } : {}
  const { allow: _allow, ...theirs } = owners?.permissions ?? {}
  const settings: Settings = { ...(o.options.settings as object), ...limits, ...walled, ...limits?.permissions && { permissions: { ...limits.permissions, deny: [...limits.permissions.deny ?? [], ...walled.permissions.deny] } }, ...owners?.permissions && !grant && { permissions: { ...theirs, deny: [...Array.isArray(owners.permissions.deny) ? owners.permissions.deny : [], ...walled.permissions.deny] } }, ...!full && !s.connectors && { disableClaudeAiConnectors: true } }
  return {
    ...o.options,
    ...owners && { settingSources: (o.options.settingSources ?? []).filter(x => x !== 'user'), ...owners.model && { model: owners.model }, ...owners.effort && { effort: owners.effort as EffortLevel } },
    ...ownFacts && { settingSources: [] },
    settings,
    ...!grant && !full && !s.connectors && { managedSettings: onlyTheseRules(o.options.cwd ?? process.cwd(), settings.permissions ?? {}) },
    ...(resumed ? { resume: s.id } : { sessionId: s.id }),
    ...(o.modelOf?.(key) && { model: o.modelOf(key) }),
    ...picks.get(key),
    ...budget !== undefined && { maxBudgetUsd: budget },
    ...grant && laneOptions(grant),
    systemPrompt: { type: 'preset', preset: 'claude_code', append: s.kage.instructions + (key.startsWith('voice:') ? VOICE_READS_LINE : '') },
    mcpServers: { ...o.options.mcpServers, ...owners && grantServers(owners.mcp, grant), kage: server },
    disallowedTools: [...o.options.disallowedTools ?? [], 'CronCreate', 'CronDelete', 'CronList'],
    env: { ...env, ...ownFacts && { CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS: '1' }, ...certFileEnv(), ...longOutput, ...compactWindow, CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1', KAGE_SESSION: '1', ...read, ...o.ssm && { KAGE_SSM_SHIM: o.ssm.shim, PATH: `${o.ssm.shim}:${env.PATH}` }, ...ssmToken && { KAGE_SSM_TOKEN: ssmToken, KAGE_SSM_SOCK: o.ssm!.sock }, ...keysToken && { KAGE_KEYS_TOKEN: keysToken, KAGE_KEYS_SOCK: o.keys!.sock } },
    canUseTool: canUse(h, key, s),
    hooks: { PreToolUse: [{ onFailure: 'block', hooks: [preToolUse(h, key, s)] }] },
  }
}

const WOKEN = 'woken'
const turnFromHere = (s?: Session) => s?.allHere && !s.stopped && s.state !== 'idle' && s.sender === 'owner' ? s.turn[0]?.uuid ?? WOKEN : undefined

const typedHere = (m: Task) => !!m.onComputer && !m.replayed && !m.scheduled && !m.job

function sendTo({ o }: Hub, live: Live) {
  return (m: ToSession) => {
    const { key, s, full } = live
    if (m.type === 'verdict') { if (m.behavior === 'allow' && !m.onComputer) s.allHere = false; if (m.behavior === 'deny') s.kage.cardDenied(); s.asks.get(m.request_id)?.(m.behavior); return }
    const from = senderOf(m), answered = live.sawState && s.state === 'idle' && !live.unseen
    s.allHere = typedHere(m) && s.allHere !== false
    if (answered) s.asked = Date.now()
    const lifts = from === 'owner' && !starterOf(key)
    if (lifts && !full && live.sawState && s.state !== 'idle' && !s.turn.length) { s.ownerTools = s.ownerThread = true; s.held.push(m); return }
    s.ownerTools ||= lifts; s.ownerThread ||= lifts; s.sender = answered || !s.turn.length ? from : lowest([lowestSender(s.turn.map(x => x.task)), from])
    const midTurn = from === 'owner' && s.sender !== 'owner' ? { ...m, content: `${OWNER_MID_TURN}\n${m.content}` } : m
    const profile = from === 'owner' && !m.job && !m.scheduled && !m.need && !m.handoff && !m.agent && !key.includes('#side-') ? s.kage.profile?.() : undefined
    const shown = profile ? { ...midTurn, content: `${midTurn.content}\n\n${profile}` } : midTurn
    const reopen = s.ownerTools && !full && s.state === 'idle' && (live.sawState ? !live.unseen : !s.turn.length)
    if (reopen && s.turn.length) { const over = s.turn.splice(0).map(x => x.task); o.onTurn?.(key, over, undefined, true); tellEnded(o, over) }
    const uuid = randomUUID(), said = userMessage(shown, uuid); s.turn.push({ task: m, mid: s.state !== 'idle', uuid, said }); if (asksForOthers(m)) s.others = true
    keepOwn(s, m)
    s.kage.onTask(m)
    s.state = 'running'; s.last = Date.now()
    if (reopen || s.carry.length) { s.carry.push(said); live.q.close() } else { live.inbox.push(said); live.unseen = true }
  }
}

function openOrReport(h: Hub, key: string, s: Session, carried?: SDKUserMessage[]) {
  try { open(h, key, s, carried) } catch (e) {
    h.o.onRun?.({ kind: 'start-failed', at: Date.now(), detail: String((e as Error)?.message ?? e) })
    throw e
  }
}

function open(h: Hub, key: string, s: Session, carried: SDKUserMessage[] = []) {
  const { o } = h
  const carries = carried.length > 0
  if (!carries) s.asked = Date.now()
  const inbox = makeInbox(carried)
  const full = s.ownerTools
  const resumed = o.hasTranscript(s.id)
  const grant = o.grantOf?.(key)
  o.ownFactSessions.opened(key, s.id, { ownFacts: !!s.ownFacts, resumed })
  if (resumed) s.kage.resumed()
  let q: Query
  const server = kageServer(h, key, s, full, key.startsWith('voice:'), () => q)
  q = o.sdk.query({ prompt: inbox, options: queryOptions(h, key, s, full, resumed, server) })
  let connected = false
  const live: Live = {
    key, s, q, inbox, full, resumed, sawState: false, unseen: false, send: () => {},
    connect: () => { if (connected || s.stopped) return; connected = o.hub().connect(key, live.send); if (carries) s.state = 'running' },
    reopen: unread => openOrReport(h, key, s, unread),
  }
  live.send = sendTo(h, live)
  s.run = { q, inbox, send: live.send, started: Date.now() }
  q.initializationResult().then(() => { live.connect(); if (full && !grant) o.onMcp?.(q) }, () => {})
  void follow(h, live)
}

function ownFactsOf(o: SdkOptions, key: string, id: string) {
  const ownFacts = o.ownFactsOnly(key)
  if (ownFacts && o.hasTranscript(id) && o.ownFactSessions.stale(key, id)) throw new Error("not started: this session holds the owner's notes, and this kagelet writes for other people")
  return { ownFacts, limits: ownFacts ? o.ownerLimits() : undefined }
}

const busyNow = (s: Session | undefined) => !!s && (s.state !== 'idle' || (inBackground(s.work, Date.now()) && 'background'))

export function sdkSessions(o: SdkOptions) {
  const sessions = new Map<string, Session>()
  const h: Hub = { o, sessions, picks: new Map(), spent: new Map() }
  const runner: Runner<ToSession> = {
    start(key, id, first) {
      const owners = first?.type === 'task' && senderOf(first) === 'owner' && !starterOf(key)
      const s: Session = sessions.get(key) ?? {
        id, state: 'idle', last: 0, beat: 0, tools: new Set(), stopped: false, asks: new Map(), turn: [], carry: [], again: [], held: [], work: noWork(), ownerTools: key.startsWith('voice:') || owners, ownerThread: owners, ...first?.type === 'task' && senderOf(first) === 'trusted' && { connectors: true as const },
        kage: o.tools(key, m => o.toHub(key, m, readBy(s)), (tool, description, input) => ask(h, key, s, tool, description, input, new AbortController().signal).then(r => r.behavior === 'allow'), () => s.turn.map(x => x.task)),
      }
      Object.assign(s, { id, stopped: false, ...ownFactsOf(o, key, id) })
      if (first?.type === 'task') keepOwn(s, first)
      try { openOrReport(h, key, s) } catch (e) { sessions.delete(key); throw e }
      sessions.set(key, s)
      o.onStart?.()
    },
    stop(key, asked) {
      const s = sessions.get(key)
      if (!s) return
      s.stopped = true
      const open = [...s.turn.splice(0).map(x => x.task), ...s.held.splice(0), ...s.again.splice(0)]
      if (open.length) o.onTurn?.(key, open)
      tellCut(o, open, asked ? 'stopped' : s.blocked ? 'blocked' : 'closed')
      tellCut(o, letGo(s.work), asked ? 'stopped' : 'left')
      denyAll(s)
      o.ssm?.drop(key)
      o.keys?.drop(key)
      s.run?.inbox.close()
      s.run?.q.close()
      sessions.delete(key)
    },
    unread: key => unreadIn(sessions.get(key)),
    lastActivity: key => sessions.get(key)?.last ?? 0,
    busy: key => busyNow(sessions.get(key)),
  }
  const turnOf = (key: string) => { const s = sessions.get(key); return s && !s.stopped && s.state !== 'idle' ? s.turn[0]?.uuid : undefined }
  const ownerTurn = (key: string) => turnOf(key) !== undefined && sessions.get(key)!.sender === 'owner'
  const watched = (): WatchedTurn[] => [...sessions].flatMap(([key, s]) => {
    const tasks = (s.turn.length ? s.turn : s.work.waiting).map(x => x.task)
    if (!tasks.length || s.state === 'idle' || key.includes('#side-kagelet-')) return []
    return [{ key, turn: s.turn[0]?.uuid ?? WOKEN, beat: s.beat, waiting: s.asks.size > 0 || Date.now() < (s.limitUntil ?? 0), working: !!s.compacting || s.tools.size > 0 || s.work.running.length > 0, tasks }]
  })
  const soleTurn = (key: string, by: string) => {
    const s = sessions.get(key)
    if (!s?.run || s.state === 'idle' || ownedByNone(s.work)) return undefined
    if (!s.turn.some(x => !x.mid && !x.waits) && !wakesAWaiter(s.work)) return undefined
    const everyRequest = [...s.turn.map(x => x.task), ...s.work.waiting.map(x => x.task), ...s.held, ...s.again]
    return allAskedBy(by, everyRequest) ? s : undefined
  }
  const endOwnTurn = (key: string, by: string) => {
    const s = soleTurn(key, by)
    if (!s) return false
    s.endedBy = by
    s.run!.q.interrupt().catch(e => { s.endedBy = undefined; log('could not interrupt a turn', logKey(key), e) })
    return true
  }
  return { runner, ownerTurn, computerTurn: (key: string) => turnFromHere(sessions.get(key)), turnOf, watched, endOwnTurn, endsOnly: (key: string, by: string) => !!soleTurn(key, by), running: () => new Set([...sessions.values()].map(s => s.id)), usage: () => [...sessions.values()].find(s => s.run && !s.stopped)?.run!.q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }) }
}


const SET_MODEL = 'Switch the model or reasoning effort of this thread, when the owner or a teammate asks for it in plain words ("use opus max", "go back to the default"). It applies from the next step and stays for the thread. Leave out what they did not ask to change.'
