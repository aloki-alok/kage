import type { whatsappCards } from './whatsapp-cards.ts'
import { callPerson } from './phone-owner.ts'
import type { ownerProfile } from './owner-profile.ts'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import type { startGoogle } from './google-start.ts'
import { log } from '../runtime/log.ts'
import type { hubSteps } from '../runtime/step-gate.ts'
import { sandboxed, type memoryDirs } from '../core/guards.ts'
import { protectConfig, toolRefusal } from '../runtime/path-guards.ts'
import { modelFor } from '../core/conversations.ts'
import { markDelivered, type ThreadMark } from '../core/thread-delta.ts'
import { readRoutesFor, webSearchFor } from './read-routes.ts'
import { asksOtherAgents, foreignAgentTags } from '../core/agents.ts'
import { Dispatcher } from '../core/sessions.ts'
import { mixRunners } from '../core/runners.ts'
import { setKey } from '../runtime/config-files.ts'
import { sessionTools } from '../runtime/kage-tools.ts'
import type { scheduler } from '../runtime/scheduler.ts'
import { mcpStatus, type needsWatch } from '../runtime/job-needs.ts'
import { sentToKagelet } from '../runtime/monitor-health.ts'
import { sdkSessions, type SdkOptions } from '../runtime/sdk-sessions.ts'
import type { deferredApprovals, liveApprovals } from '../runtime/deferred-approvals.ts'
import type { runnerRecord } from '../core/runner-health.ts'
import type { limitPause } from '../runtime/limit-pause.ts'
import { asCounted, type rerunNote } from '../core/rerun.ts'
import type { sessionHandoff } from './handoff.ts'
import type { lostRuns } from '../runtime/lost-runs.ts'
import type { ssmRelay } from '../runtime/ssm-relay.ts'
import type { keyProxy } from '../runtime/key-proxy.ts'
import type { trustFor } from './trust.ts'
import { restoreHolds, routeReply } from '../runtime/session-link.ts'
import { readToken } from '../runtime/owner-key.ts'
import type { costRecorder, runEvents, Ledgers } from '../runtime/ledger.ts'
import { ownFactSessions } from '../runtime/own-fact-sessions.ts'
import { ownerClaude } from '../runtime/owner-claude.ts'
import { limitsOrTell, ownerLimits } from '../runtime/owner-limits.ts'
import { tmuxPanes } from '../runtime/tmux-panes.ts'
import { readCommand } from '../runtime/kagelets/manager.ts'
import type { hubKagelets } from './kagelets.ts'
import type { loadSdk, sdkSessionOptions } from './sdk-setup.ts'
import { turnReplies } from '../connectors/siri.ts'
import type { startConnectors } from './connectors.ts'
import type { appHands } from './app-hands.ts'
import type { progressLines } from './progress.ts'
import type { dreams } from './dreams.ts'
import { DREAM_KEY, flagRow, type DreamSend } from '../core/dream.ts'
import type { openTurns } from '../runtime/open-turns.ts'
import type { threadNotices } from './thread-notices.ts'
import type { turnEnds } from './turn-ends.ts'
import type { closedThreads } from '../runtime/closed-threads.ts'
import { ownerLines } from '../core/messages.ts'
import type { waitingUpkeep } from './waiting-upkeep.ts'
import { answeredAsk } from '../core/ledgers.ts'
import { ghIssueLinks, type issueReporter } from '../runtime/issue-report.ts'
import { DEFAULT_MODEL, type Config } from '../core/config.ts'
import type { Store } from '../runtime/store.ts'
import type { Task } from '../core/task.ts'
import type { ToSession } from '../runtime/protocol.ts'
import type { slackSide } from './slack-side.ts'
import type { appNotices, ownerOutlets } from './owner-channel.ts'
import type { startBrowser } from './browser-start.ts'
type Memory = ReturnType<typeof memoryDirs>
type Slack = Awaited<ReturnType<typeof slackSide>>
type Outlets = ReturnType<typeof ownerOutlets>
type Browsing = ReturnType<typeof startBrowser>
type Why = Parameters<typeof rerunNote>[0]
type Connected = ReturnType<typeof startConnectors>
type Paned = {
  NAME: string; ENV_FILE: string; CLAUDE: string; CODE: string; config: Config; OWNER_KEY: string
  ssm: ReturnType<typeof ssmRelay>; SSM_SOCK: string; SSM_SHIM: string
  d: () => Dispatcher<ToSession>; mem: () => Memory; placeOf: (key: string) => string; store: Store
}

export function paneRunner(o: Paned) {
  const { NAME, ENV_FILE, CLAUDE, CODE, config, ssm, SSM_SOCK, SSM_SHIM, OWNER_KEY, placeOf, store } = o
  return tmuxPanes({
    name: NAME, envFile: ENV_FILE, claude: CLAUDE,
    settings: () => ({ autoMemoryDirectory: o.mem().own, ...protectConfig(ENV_FILE, CODE, undefined, config.harness?.sandbox === true) }),
    ssm: { sock: SSM_SOCK, shim: SSM_SHIM, issue: key => ssm.issue(key), drop: key => ssm.drop(key) },
    ownerKey: OWNER_KEY,
    idOf: key => o.d().idOf(key),
    placeOf,
    onStart: () => store.saveSessions(o.d().saved()),
  })
}

type Wired = {
  NAME: string; Title: string; DIR: string; CODE: string; ENV_FILE: string; PROJECT: string; OWNER_KEY: string
  config: Config; harness: NonNullable<Config['harness']>; kl: NonNullable<Config['kagelets']>; conn: NonNullable<Config['connectors']>
  store: Store; ledgers: Ledgers; runs: ReturnType<typeof runEvents>; trust: ReturnType<typeof trustFor>; placeOf: (key: string) => string
  deferred: ReturnType<typeof deferredApprovals>; live: ReturnType<typeof liveApprovals>
  ssm: ReturnType<typeof ssmRelay>; SSM_SOCK: string; SSM_SHIM: string; keys: ReturnType<typeof keyProxy>; KEYS_SOCK: string; steps: ReturnType<typeof hubSteps>
  slack: Slack['slack']; bot: Slack['bot']; user: Slack['user']; off: Slack['off']
  MEM: Memory; kag: ReturnType<typeof hubKagelets>; needs: ReturnType<typeof needsWatch>; ownFacts: ReturnType<typeof ownFactSessions>
  ownToken: () => boolean; runnerNow: ReturnType<typeof runnerRecord>; progress: ReturnType<typeof progressLines>
  calm: ReturnType<typeof appNotices>['calm']; appKeep: Outlets['appKeep']; owner: Outlets['owner']
  profile: ReturnType<typeof ownerProfile>; google: ReturnType<typeof startGoogle>; upkeep: ReturnType<typeof waitingUpkeep>
  waCardsOut: ReturnType<typeof whatsappCards>; hands: ReturnType<typeof appHands>; tmux: ReturnType<typeof tmuxPanes>
  reporter: ReturnType<typeof issueReporter> | undefined; recordCost: ReturnType<typeof costRecorder>
  browser: Browsing['browser']; BROWSER_BLOCK: Browsing['BROWSER_BLOCK']; SCREEN: Browsing['SCREEN']
  turns: ReturnType<typeof openTurns>; ends: ReturnType<typeof turnEnds>; handoff: ReturnType<typeof sessionHandoff>
  blocked: ReturnType<typeof closedThreads>['blocked']; dropped: ReturnType<typeof threadNotices>['dropped']; failed: (m: ToSession) => void
  noteOf: (why: Why, t: Task) => ReturnType<typeof rerunNote>
  sessionOptions: (claude: string) => ReturnType<typeof sdkSessionOptions>; sdkLib: Awaited<ReturnType<typeof loadSdk>>
  waSelf: () => string | undefined; d: () => Dispatcher<ToSession>
  connectors: () => Pick<Connected, 'github' | 'meeting' | 'sms' | 'siri' | 'replies' | 'jobs' | 'whereOf' | 'waChat'>
  schedules: () => ReturnType<typeof scheduler>; limits: () => ReturnType<typeof limitPause>; retries: () => ReturnType<typeof lostRuns>
  dreaming: () => ReturnType<typeof dreams>
}

function sessionContext(o: Wired): SdkOptions['tools'] {
  const { Title, DIR, ENV_FILE, config, kl, conn, store, ledgers, runs, trust, placeOf, slack, bot, user, off, MEM, kag } = o
  const { progress, calm, profile, google, upkeep, appKeep, owner, waCardsOut, hands, reporter, browser, BROWSER_BLOCK, SCREEN } = o
  return (key, send, approve, turn) => {
    const { github, meeting, sms, jobs, whereOf, waChat } = o.connectors(), schedules = o.schedules()
    return sessionTools({
      chat: key, calm, onAck: (channel, ts, text) => progress.acked(key, channel, ts, text), onChange: progress.changed, waSelf: () => o.waSelf(), profile, google: google.api, ...webSearchFor(key, config), title: Title, bot, user, owner: () => slack.ids.owner, botDm: () => slack.ids.botDm, dir: DIR, ledgers, send, memory: MEM, turn, cardOut: waCardsOut.send, cardPosted: upkeep.cardPosted, markHandled: upkeep.mark, slack: !off, appHolds: off ? () => true : appKeep.holds, appLater: off ? () => {} : appKeep.card,
      schedules: { add: j => jobs.add(key, j, Date.now()), remove: id => jobs.remove(key, id), removeAnywhere: jobs.removeAnywhere, list: () => schedules.list(key), hookUrl: id => jobs.hookUrl(id), tune: (id, t) => schedules.tune(key, id, t, Date.now()), scripts: { approve: schedules.approveScript, ask: schedules.askAboutScript }, restore: id => jobs.swaps.restore(key, id, Date.now()), move: (id, to) => schedules.move(key, id, to, Date.now()), measures: kag.jobGoals }, ownerChannel: () => off ? undefined : config.owner?.channel, decidePolicy: config.owner?.decidePolicy, tellOwner: text => void owner.say(ownerLines.privateNote(turn().length ? whereOf(turn().at(-1)!) : placeOf(key), text)),
      afk: slack.afk?.command,
      follow: slack.follow, waChat: waChat(key),
      settings: { set: (key, value) => setKey(ENV_FILE, key, value) }, app: hands,
      kagelet: key.split('#side-kagelet-')[1], handedOnly: () => kag.handedOnly(key), dreaming: key.split('#side-kdream-')[1], kageletMemory: kag.kmem, ...key === DREAM_KEY ? { dreamLessons: (a: DreamSend) => o.dreaming().lessons(a) } : !key.includes('#side-') && { flagKnowledge: f => ledgers.add('flags', flagRow(randomUUID().slice(0, 8), key, f)) },
      browser: browser && { call: browser.call, block: BROWSER_BLOCK },
      ...reporter && { report: reporter }, issueLinks: ghIssueLinks(), tagWaits: () => !!github?.tagWaits(key),
      foreignAgents: () => asksOtherAgents(config) ? [] : foreignAgentTags(slack.ids.apps ?? [], slack.ids.owner),
      meetbot: meeting && { join: meeting.join }, sms: sms?.campaigns, screen: SCREEN,
      shellRefusal: command => toolRefusal('Bash', { command }, 'owner', { ownerMemory: MEM.owner, envFile: ENV_FILE }),
      ...conn.call?.command && { phone: { people: () => conn.call?.people ?? [], ownerJob: (id: string) => store.schedules().some(j => j.id === id && (j.byOwner || j.fromOwner)), dial: (who: string, reason: string) => callPerson(conn.call?.command, who, reason) } },
      dbRead: { command: () => readCommand(kl.dbRead?.command ?? undefined, store, key.split('#side-kagelet-')[1] ?? ''), maxRows: kl.dbRead?.maxRows || 200 }, ...readRoutesFor(key, config),
      kagelets: { list: () => kag.manager.list(Date.now()), manage: (a, ask) => kag.manager.manage(a, Date.now(), ask) }, approve,
      event: (kind, detail) => runs.emit(key, kind, detail), trust: trust.session,
      onReport: r => { schedules.reported(key); kag.routes.reported(key, r) }, message: (to, text) => kag.routes.message(key, to, text), toManager: needs => kag.needs.add(key, key.split('#side-kagelet-')[1] ?? '', needs, Date.now()), tellKagelet: kag.tellFrom(key),
    })
  }
}

export function sdkRunner(o: Wired) {
  const { CODE, ENV_FILE, PROJECT, OWNER_KEY, config, harness, store, runs, ssm, SSM_SOCK, SSM_SHIM, keys, KEYS_SOCK, steps, slack, deferred, live } = o
  const { MEM, kag, needs, ownFacts, ownToken, runnerNow, progress, owner, tmux, recordCost, turns, ends, handoff, blocked, dropped, failed, sessionOptions, sdkLib } = o
  if (!sdkLib) return undefined
  const sdk = sdkSessions({
    sdk: sdkLib.lib, onRun: runnerNow.see, ownToken,
    deferred, live, onReached: tasks => turns.reached(tasks),
    hub: () => o.d(),
    tools: sessionContext(o),
    hasTranscript: tmux.hasTranscript, project: PROJECT, trustedNow: person => (slack.ids.trusted ?? []).includes(person),
    toHub: (key, m, read) => routeReply(key, m, o.connectors().replies, read), ownerIds: [slack.ids.owner, slack.ids.botDm],
    options: sessionOptions(sdkLib.claude),
    onMcp: q => { if (needs.watching()) void mcpStatus(q).then(needs.seen).catch(e => log('mcp status failed', e)) },
    ownerMemory: MEM.owner, ownMemory: MEM.own, sharedTools: config.sharedTools,
    envFile: ENV_FILE,
    codeDir: CODE, readToken: readToken(OWNER_KEY), sandbox: owner => sandboxed(config.harness?.sandbox, owner), commandOutput: () => config.harness?.commandOutputChars, compactTokens: () => config.harness?.compactTokens,
    ssm: { sock: SSM_SOCK, shim: SSM_SHIM, issue: (key, owner) => ssm.issue(key, owner), drop: key => ssm.drop(key) }, steps,
    keys: { sock: KEYS_SOCK, issue: (key, owner) => keys.issue(key, owner), drop: key => keys.drop(key) }, silent: runs.silent,
    onStart: () => store.saveSessions(o.d().saved()), ownerLimits: limitsOrTell(() => ownerLimits(process.cwd()), text => void owner.say(text)), lean: ownFacts => ownFacts ? ownerClaude(process.env, process.cwd()) : harness.leanSessions === false ? undefined : ownerClaude(),
    onCheckAnswer: (key, id, at) => o.schedules().answered(key, id, at),
    onResult: (key, total, resumed, limited, error, tokens, turn) => {
      let estimated = false; const usd = recordCost(key, total, resumed, tokens, o.d().idOf(key), () => { estimated = true }) ?? 0, transcript = o.d().idOf(key) ? `${PROJECT}/${o.d().idOf(key)}.jsonl` : ''
      if (turn) runs.result(key, { ...turn, estimated }); kag.routes.ended(key, usd, transcript, Date.now(), limited, error)
      void progress.ended(key); o.connectors().siri?.ended(key, () => turnReplies(transcript), { limited, failed: !!error })
    },
    budgetOf: kag.budgetOf,
    modelOf: key => modelFor(key, config.harness?.jobModel, k => k.includes('#side-kdream-') ? DEFAULT_MODEL : k.startsWith('voice:') && config.connectors?.voice?.model ? config.connectors.voice.model : kag.modelOf(k), id => store.schedules().find(s => s.id === id)?.model),
    onBlocked: blocked, onDropped: dropped,
    onTurn: (key, tasks, limit, done) => o.limits().turn(key, tasks, limit, Date.now(), done), onEnded: (tasks, unsaid, unreplied, dropped) => { turns.closed(tasks); ends.ended(tasks, unsaid, unreplied, dropped); o.retries().settled(tasks) }, onLost: (key, tasks) => { o.retries().add(key, tasks, Date.now()); turns.closed(tasks) }, onExit: key => (runs.end(key, 'cut: the process ended'), void progress.ended(key)), onRerun: (key, cut, unread) => handoff.handBack(key, [...cut.map(t => asCounted(t, o.noteOf('exit', t), 'exit')), ...unread]).forEach(failed), onCut: (tasks, why, cause) => { turns.closed(tasks); o.retries().settled(tasks); ends.cut(tasks, why, cause) },
    grantOf: kag.grantOf, ownFactsOnly: kag.ownFactsOnly, handedOnly: kag.handedOnly, ownFactSessions: ownFacts, allowOf: kag.allowOf, reviewHeld: kag.reviewHeld,
    onTool: (key, tool, refused) => (progress.tool(key, tool), runs.emit(key, refused ? 'refusal' : 'tool', refused ? `${tool}: ${refused}` : tool)),
  })
  mkdirSync(MEM.own, { recursive: true })
  return sdk
}

type Pooled = {
  DIR: string; CLAUDE: string; MAX: number; IDLE_MIN: number; OWNER_KEY_IS_NEW: boolean; store: Store; ledgers: Ledgers
  slack: Slack['slack']; handoff: ReturnType<typeof sessionHandoff>; sdk: ReturnType<typeof sdkRunner>; tmux: ReturnType<typeof tmuxPanes>; ownFacts: ReturnType<typeof ownFactSessions>
}

export function sessionDispatcher(o: Pooled) {
  const { DIR, CLAUDE, MAX, IDLE_MIN, OWNER_KEY_IS_NEW, store, ledgers, slack, handoff, sdk, tmux, ownFacts } = o
  const saved = store.sessions()
  const runningAtStart = tmux.adoptable(OWNER_KEY_IS_NEW)
  for (const [k, id] of Object.entries(saved)) if (!tmux.hasTranscript(id) && !runningAtStart.has(id)) { delete saved[k]; store.forget(k) }
  const onPane = new Set(Object.keys(saved).filter(k => runningAtStart.has(saved[k]!)))
  const runner = !sdk ? tmux.runner : onPane.size ? mixRunners(tmux.runner, sdk.runner, onPane) : sdk.runner
  const d: Dispatcher<ToSession> = new Dispatcher<ToSession>(runner, {
    max: MAX, idleMs: IDLE_MIN * 60_000, connectMs: (CLAUDE.includes('development-channels') ? 30 : 3) * 60_000,
    evictMs: 2 * 60_000, newId: randomUUID, saved, stale: ownFacts.stale, onHeld: ownFacts.held, onKept: (key, m) => { if (m.type === 'task') handoff.accepted(key, m) }, onSent: (key, m) => { if (m.type === 'task') slack.delivered(m); if (m.type === 'task') handoff.sent(key, m); if (sdk && !onPane.has(key) && m.type === 'task' && m.scheduled && m.job) sentToKagelet(store, key, m.job, m.replayed); const marks = m.type === 'task' && markDelivered((store.load('threadMarks') ?? {}) as Record<string, ThreadMark>, key, m, d.idOf(key)); if (marks) store.save('threadMarks', marks) }, onAccepted: (_key, m) => { const thread = m.type === 'task' ? answeredAsk(m, ledgers.text('waiting'), slack.ids.botDm) : undefined; if (thread) ledgers.add('waiting', ['answered', thread, '', '']) },
  })
  const adopt = () => {
    d.adopt(Object.keys(saved).filter(k => runningAtStart.has(saved[k]!)), Date.now())
    restoreHolds(DIR, d)
  }
  return { runningAtStart, onPane, runner, d, adopt }
}
