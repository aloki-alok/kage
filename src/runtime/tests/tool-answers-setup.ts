import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk'
import { DREAM_KEY } from '../../core/dream.ts'
import { SENDERS } from '../../core/gate.ts'
import { Dispatcher } from '../../core/sessions.ts'
import type { Task } from '../../core/task.ts'
import { sessionTools } from '../kage-tools.ts'
import { openLedgers } from '../ledger.ts'
import { ownFactSessions } from '../own-fact-sessions.ts'
import { toolRefusal } from '../path-guards.ts'
import { openWebSearch } from '../tools/web-search-tools.ts'
import type { ToSession } from '../protocol.ts'
import { sdkSessions } from '../sdk-sessions.ts'
import { openStore } from '../store.ts'
import { fakeSdk } from './fake-sdk.ts'

type Run = { key: string; task: Partial<Task>; kagelet?: string; grant?: string[]; handedOnly?: true; dreaming?: string; dreamLessons?: true; slack?: false }
type Tools = ReturnType<typeof sessionTools>
export type Answers = Record<string, string>

const SHARED = ['mcp__shared__']
const TASK: Task = {
  type: 'task', content: 'Task from Sam: hi', fromOwner: false,
  meta: { channel: 'C0TEST1', thread_ts: '5.5', place: '#general', permalink: 'https://x/p' }, origin: { channel: 'C0TEST1', ts: '5.5' },
}
const PLACE = { channel: TASK.meta.channel, thread_ts: TASK.meta.thread_ts }
const chat = (task: Partial<Task>, more: Partial<Run> = {}): Run => ({ key: 'C0TEST1:5.5', task, ...more })
const call = (fromOwner: boolean): Run => ({ key: 'voice:test-call', task: { fromOwner, meta: { ...TASK.meta, channel: 'voice' } } })
const lane = (grant: string[], more: Partial<Run> = {}): Run => ({ key: 'C0TEST2:6.6', task: { fromOwner: true, scheduled: true, job: 'J1' }, kagelet: 'watch', grant, ...more })

export const RUNS: Record<string, Run> = {
  owner: chat({ fromOwner: true }),
  'owner, no Slack': chat({ fromOwner: true }, { slack: false }),
  'owner on a call': call(true),
  "owner's job": chat({ fromOwner: true, scheduled: true, job: 'J1' }),
  trusted: chat({ trusted: 'UTESTTRUST1' }),
  teammate: chat({}),
  "teammate's job": chat({ scheduled: true, job: 'J1' }),
  voice: call(false),
  agent: chat({ agent: { app: 'A0TEST1' } }),
  guest: chat({ guest: 'UTESTGUEST1', asOwner: 'thread' }),
  'kagelet, no grant': lane([]),
  'kagelet, named tools': lane(['mcp__mail__send', 'mcp__kage__browser_tabs', 'db_read', 'WebFetch']),
  'kagelet, all tools': lane(['all']),
  'kagelet, handed work only': lane(['all'], { handedOnly: true }),
  dream: { key: DREAM_KEY, task: { fromOwner: true, scheduled: true, job: 'dream' }, dreamLessons: true },
  "kagelet's dream": lane([], { kagelet: undefined, dreaming: 'watch' }),
}

const never = (): never => { throw new Error('the recording ran a tool for real') }
const mute = new Proxy({}, { get: (_, area) => area === 'then' ? undefined : new Proxy(never, { get: () => never }) }) as never

const everyTool = (r: Run, turn: () => Task[]): Tools => sessionTools({
  title: 'Kage', bot: mute, user: mute, owner: () => 'UOWNER', botDm: () => 'DBOT', dir: mkdtempSync(join(tmpdir(), 'kage-answers-')),
  ledgers: openLedgers(mkdtempSync(join(tmpdir(), 'kage-answers-'))), send: () => {}, memory: { own: '/own-memory', owner: '/owner' },
  schedules: { add: never, remove: never, list: () => [], tune: () => 'no', scripts: { approve: () => 'no', ask: () => 'no' }, restore: () => 'no', move: () => 'no' }, afk: never,
  follow: { set: never, stop: never, clear: never, live: () => true }, waChat: { takeOver: never, stop: never },
  calm: { on: () => true, keep: () => false, more: () => '' }, turn, slack: r.slack, kagelet: r.kagelet, handedOnly: () => r.handedOnly === true, dreaming: r.dreaming,
  ...r.dreamLessons && { dreamLessons: () => '' }, flagKnowledge: () => {}, report: { repo: () => 'x/y', system: 'x', approve: never } as never,
  issueLinks: { repos: () => [] } as never, kageletMemory: { propose: never, decide: never, open: () => '', notes: () => [] } as never,
  dbRead: { command: () => undefined, maxRows: 1 }, dbRoutes: { routes: () => ({ main: 'false' }), maxRows: 1 }, kagelets: { list: () => '', manage: never },
  app: { ask: never } as never, settings: { set: () => {} }, approve: never, browser: { call: never, block: [] }, meetbot: { join: () => 'no' },
  google: { search: never, read: never, upcoming: never }, webSearch: openWebSearch(never), profile: { block: () => '', set: () => {}, forget: () => {} },
  phone: { people: () => [], ownerJob: () => false, dial: never }, sms: {} as never, screen: { act: never } as never,
  message: () => '', toManager: () => '', tellKagelet: () => '',
})

const settle = async (times = 4) => { for (let i = 0; i < times; i++) await new Promise(r => setImmediate(r)) }

async function open(r: Run) {
  const sdk = fakeSdk({}), store = openStore(':memory:')
  const ended: { silent: boolean; unanswered: boolean }[] = []
  let cards = 0, tools!: Tools, server!: Parameters<typeof createSdkMcpServer>[0], hub!: Dispatcher<ToSession>
  const sessions = sdkSessions({
    sdk: { query: sdk.query as never, createSdkMcpServer: (c => { server = c; return createSdkMcpServer(c) }) as typeof createSdkMcpServer, tool },
    hub: () => hub, tools: (_key, _send, _approve, turn) => tools = { ...everyTool(r, turn), askOwner: async () => { cards++ } },
    toHub: () => {}, ownerIds: ['UOWNER'], options: {}, ownerMemory: '/owner', ownMemory: '/own-memory', sharedTools: SHARED, codeDir: '/code/kage', envFile: '/cfg/env', hasTranscript: () => false,
    grantOf: () => r.grant, ownFactsOnly: () => false, handedOnly: () => r.handedOnly === true, ownFactSessions: ownFactSessions(store, () => false), ownerLimits: () => ({ folder: {}, all: {} }),
    onEnded: (_tasks, unsaid, unreplied) => { ended.push({ silent: unsaid !== undefined, unanswered: unreplied !== undefined }) },
  })
  hub = new Dispatcher<ToSession>(sessions.runner, { max: 2, idleMs: 60_000, connectMs: 60_000, evictMs: 1, stale: () => false, onHeld: () => {}, newId: () => '11111111-1111-4111-8111-111111111111' })
  const send = async () => { hub.task(r.key, { ...TASK, ...r.task }, 0); await settle() }
  await send()
  return { run: sdk.runs[0]!, server, tools, ended, send, cards: () => cards, stop: () => sessions.runner.stop(r.key) }
}
type Opened = Awaited<ReturnType<typeof open>>

const wordsOf = (name: string, text: string) => text.startsWith(name) ? `<tool>${text.slice(name.length)}` : text.replace(`never holds ${name},`, 'never holds <tool>,')

async function step(s: Opened, name: string, input: Record<string, unknown>) {
  const { hooks, canUseTool } = s.run.options
  const hook = (await hooks.PreToolUse[0].hooks[0]({ hook_event_name: 'PreToolUse', tool_name: name, tool_input: input }, undefined, {})).hookSpecificOutput
  const guard = hook?.permissionDecision === 'deny' ? `refused: ${wordsOf(name, hook.permissionDecisionReason)}` : 'let through'
  const before = s.cards(), signal = new AbortController()
  const asked = canUseTool(name, input, { signal: signal.signal })
  const card = s.cards() > before
  signal.abort()
  const said = await asked
  return `${guard} | ${card ? 'needs a card' : said.behavior === 'allow' ? 'runs' : `no card: ${wordsOf(name, said.message)}`}`
}

function offer(s: Opened, name: string) {
  const own = /^mcp__kage__(.*)$/s.exec(name)?.[1]
  const t = s.server.tools!.find(x => x.name === own)
  return t ? `offered${t._meta?.['anthropic/alwaysLoad'] ? ', loaded first' : ''}${t.annotations?.readOnlyHint ? ', read only' : ''}` : 'not offered'
}

async function carriedOn(name: string, fromOwner: boolean) {
  const task = { ...TASK, fromOwner, asOwner: 'thread' as const }
  const t = everyTool(RUNS.owner!, () => [task])
  t.onTask(task)
  const own = t.tools.find(x => `mcp__kage__${x.name}` === name)
  const said = own && await Promise.race([(async () => own.run({ ...PLACE, what: 'x', command: 'x', result: 'x' }))().catch((e: Error) => ({ text: e.message })), settle(1)])
  return typeof said?.text === 'string' && said.text.startsWith('refused: you carry on this conversation') ? wordsOf(name, said.text) : 'open'
}

async function post(s: Opened, name: string, input: Record<string, unknown>) {
  await s.send()
  s.run.emit({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'tool_use', id: 't1', name, input }] } })
  s.run.emit({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1' }] } })
  s.run.emit({ type: 'result', subtype: 'success', is_error: false, result: 'Some last words.', total_cost_usd: 0 })
  await settle()
  const end = s.ended.at(-1)!
  return end.silent ? 'no post' : end.unanswered ? 'a post' : 'an answer'
}

const guardOnly = (name: string, input: Record<string, unknown>, sender: string | undefined) =>
  wordsOf(name, toolRefusal(name, input, sender, { ownerMemory: '/owner', envFile: '/cfg/env', sharedTools: SHARED, folders: [], past: [], session: undefined }) ?? 'let through')

const parsed = (label: string) => {
  const at = label.indexOf(' {')
  return at < 0 ? { name: label, input: {} } : { name: label.slice(0, at), input: JSON.parse(label.slice(at + 1)) as Record<string, unknown> }
}

export async function toolAnswers(labels: string[]): Promise<Record<string, Answers>> {
  const all: Record<string, Answers> = Object.fromEntries(labels.map(l => [l, {}]))
  for (const [who, r] of Object.entries(RUNS)) {
    const s = await open(r)
    for (const label of labels) {
      const { name, input } = parsed(label)
      all[label]![who] = `${offer(s, name)} | ${await step(s, name, input)}`
    }
    s.stop()
  }
  const s = await open(RUNS.owner!)
  s.run.emit({ type: 'result', subtype: 'success', is_error: false, result: '', total_cost_usd: 0 })
  await settle()
  for (const label of labels) {
    const { name, input } = parsed(label), row = all[label]!
    for (const sender of [...SENDERS, undefined]) row[`pane, ${sender ?? 'no sender'}`] = guardOnly(name, input, sender)
    row['counts as'] = await post(s, name, input)
    row['where Kage carries on, a teammate'] = await carriedOn(name, false)
    row['where Kage carries on, the owner'] = await carriedOn(name, true)
  }
  s.stop()
  return all
}

export async function offeredTools(): Promise<string[]> {
  const names = new Set<string>()
  for (const r of Object.values(RUNS)) {
    const s = await open(r)
    for (const t of s.server.tools!) names.add(t.name)
    s.stop()
  }
  return [...names].sort()
}
