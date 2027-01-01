#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { whatsappCards } from './whatsapp-cards.ts'
import { appPresence } from '../runtime/app-presence.ts'
import { callOwner } from './phone-owner.ts'
import { offHours, ownerZone } from '../core/owner-profile.ts'
import { ownerProfile, prefillOwnerProfile } from './owner-profile.ts'
import { claimHub, exitOnSignals, importCrons, importThreadsFile, nameUnnamed, startupNotes } from './startup.ts'
import { wahaSelf } from '../connectors/whatsapp-owner.ts'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import { load, slackReached } from './config.ts'
import { startGoogle } from './google-start.ts'
import { log, logKey, tapLog } from '../runtime/log.ts'
import { connectorHealth } from '../core/connector-health.ts'
import { listenForCommands } from '../connectors/slack/commands.ts'
import { connectSlack } from '../connectors/slack/connect.ts'
import { slackSide } from './slack-side.ts'
import { LOCAL_DM } from '../core/slack-setup.ts'
import { appHomeLink } from '../core/conversations.ts'
import { jevAfk, jevCheck, jevTriage } from '../connectors/jev.ts'
import { jevConfig } from '../core/jev.ts'
import { hubSteps } from '../runtime/step-gate.ts'
import { memoryDirs } from '../core/guards.ts'
import { placeFor, sessionKey } from '../core/conversations.ts'
import { senderOf } from '../core/gate.ts'
import { asksOtherAgents } from '../core/agents.ts'
import { savedThreadsIn } from '../runtime/thread-list.ts'
import { hubFiles, sweepKeptCopies } from '../runtime/config-files.ts'
import { DEFAULT_MODEL } from '../core/config.ts'
import type { Task } from '../core/task.ts'
import { homeThread, postAsKage, threadPing } from '../runtime/kage-tools.ts'
import { scheduler } from '../runtime/scheduler.ts'
import { runJobs } from '../runtime/jobs.ts'
import { stallWatch } from '../runtime/stalls.ts'
import { personWaits } from '../core/person-waits.ts'
import { needsWatch, sdkLook } from '../runtime/job-needs.ts'
import { jobRan } from '../runtime/monitor-health.ts'
import { tripwireCfg } from '../runtime/probe-jobs.ts'
import { answerDeferred, deferredApprovals, liveApprovals } from '../runtime/deferred-approvals.ts'
import { ownerNotes } from '../runtime/owner-notes.ts'
import { runnerRecord } from '../core/runner-health.ts'
import { failedReader, previewReader, topicReader } from '../runtime/topics.ts'
import { cardVerdictCells } from '../core/held-review.ts'
import { threadVerdicts } from '../core/thread-answer.ts'
import { limitPause } from '../runtime/limit-pause.ts'
import { listed, postedSince, rerunNote, type Why } from '../core/rerun.ts'
import { hubInbox, recover, sessionHandoff } from './handoff.ts'
import { lostMessages, lostRuns } from '../runtime/lost-runs.ts'
import { findPlugin, ssmRelay } from '../runtime/ssm-relay.ts'
import { keyProxy } from '../runtime/key-proxy.ts'
import { trustFor } from './trust.ts'
import { ownerKey } from '../runtime/owner-key.ts'
import { openStore } from '../runtime/store.ts'
import { costRecorder, openLedgers, runEvents } from '../runtime/ledger.ts'
import { ownFactSessions } from '../runtime/own-fact-sessions.ts'
import { readClaudeLogin } from '../runtime/claude-login.ts'
import { claudeProject } from '../runtime/tmux-panes.ts'
import { kageletDeliver } from '../runtime/kagelets/notes.ts'
import { hubKagelets } from './kagelets.ts'
import { startBrowser } from './browser-start.ts'
import { loadSdk, sdkSessionOptions } from './sdk-setup.ts'
import { agentCommands } from './agent-commands.ts'
import { lostWhilePaused, ownerCommands } from './owner-commands.ts'
import { relayRules } from './relay-rules.ts'
import { startConnectors } from './connectors.ts'
import { hubUpdates } from './updates.ts'
import { morningEdit } from './morning-edit.ts'
import { ownerDigests } from './owner-digests.ts'
import { appHands } from './app-hands.ts'
import { askSocket } from '../runtime/hub-client.ts'
import { ownerInbox } from './inbox.ts'
import { appNotices, ownerOutlets } from './owner-channel.ts'
import { connectorAsks } from './connector-asks.ts'
import { progressLines } from './progress.ts'
import { safeReply } from '../core/outbound.ts'
import { dreams } from './dreams.ts'
import { mentionToKeep } from '../core/mentions.ts'
import { DREAM_LIMITS } from '../core/dream.ts'
import { INBOX_KEPT_MS, openTurns } from '../runtime/open-turns.ts'
import { quietTurns } from '../core/quiet-turns.ts'
import { threadNotices } from './thread-notices.ts'
import { turnEnds } from './turn-ends.ts'
import { closedThreads } from '../runtime/closed-threads.ts'
import { threadRotator } from '../runtime/thread-rotate.ts'
import { ownerLines } from '../core/messages.ts'
import { postEvent } from '../core/post-kinds.ts'
import { waitingUpkeep } from './waiting-upkeep.ts'
import { openWaiting } from '../core/ledgers.ts'
import { ghWorkResults, issueReporter } from '../runtime/issue-report.ts'
import { ownerJobs } from './owner-jobs.ts'
import { askPausedJob, closePausedJob, editedScriptAsked } from './paused-job-asks.ts'
import { jobBudget } from './job-budget.ts'
import { selfCheck } from './self-check.ts'
import { hubClocks } from './clocks.ts'
import { masker, oncePerRun } from '../runtime/chat-page.ts'
import { hubThreadMeta, openAppSocket } from './app-socket.ts'
import { threadControl } from './thread-control.ts'

import { paneRunner, sdkRunner, sessionDispatcher } from './session-wiring.ts'
const { ENV_FILE, NAME, Title, TEAMMATES, TRUSTED_PEOPLE, TEAMMATE_EMAILS, TRUSTED_APPS, config, secrets, slack: setup, slackHttp, liveClients } = load()
const { harness = {}, kagelets: kl = {}, afk = {}, connectors: conn = {} } = config
const health = connectorHealth(Date.now())
tapLog(a => health.see(a, Date.now()))
const DIR = dirname(ENV_FILE), HUB = hubFiles(DIR)
const CODE = dirname(dirname(dirname(fileURLToPath(import.meta.url))))
const STARTED = await claimHub(DIR, HUB.sock)
const CLAUDE = process.env.KAGE_CLAUDE || (log('KAGE_CLAUDE is not set: start Kage with kage start'), process.exit(1))
if (process.platform === 'darwin') spawn('caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' }).on('error', () => {}).unref()
const MAX = harness.maxSessions || 4
const IDLE_MIN = harness.idleMinutes || 30
exitOnSignals(DIR)
const COMMANDS = new Map<string, string>(Object.entries(conn.commands ?? {}))
const store = openStore(HUB.db)
const deferred = deferredApprovals(store, v => ledgers.add('card-verdicts', cardVerdictCells(v)), () => kl.denyHoldDays ?? 7), live = liveApprovals(), notes = ownerNotes(store), sessionKeys = () => [...Object.keys(d.saved()), ...savedThreadsIn(HUB.db).map(t => t.key)]
const hide = oncePerRun(() => masker({ ownerKey: OWNER_KEY, secrets }, sessionKeys()))
const answerCard = (id: string, behavior: 'allow' | 'deny', always?: true, onComputer?: true) => answerDeferred(deferred, (key, answer) => handoff.answered(key, { ...answer, ...onComputer && { onComputer } }).forEach(failed), id, behavior, Date.now(), always && (c => kag.alwaysAllow(c.key, c.tool, c.input)))
const SSM_SOCK = `${DIR}/ssm.sock`, SSM_SHIM = `${CODE}/src/cli/ssm-plugin-shim`, relays = relayRules({ ownerOnly: key => store.relayOk(key), turns: () => sdk, steps: { allow: key => steps.allow(key), passOf: key => steps.passOf(key) } })
const ssm = ssmRelay({ path: SSM_SOCK, plugin: findPlugin(undefined, [SSM_SHIM]), ...relays, log })
const KEYS_SOCK = `${DIR}/keys.sock`, keys = keyProxy({ path: KEYS_SOCK, routes: config.sessionKeys ?? {}, trusted: relays.trusted, log })
const ledgers = openLedgers(DIR, undefined, line => log(line), (name, cells) => { if (name === 'posted' && cells[3]) runs.posted(cells[3]) })
const runs = runEvents(ledgers, randomUUID)
const trust = trustFor({ store, ledgers, mode: () => config.trust?.mode ?? 'on' })
const placeOf = (key: string) => placeFor(k => store.conversation(k)?.place ?? store.chatPlace(k), key)
const upkeep = waitingUpkeep({ ledgers, saved: store, openCards: () => [...deferred.open(Date.now()), ...live.open()], edit: (channel, ts, text) => bot.chat.update({ channel, ts, text }) }), waitingInbox = ownerInbox({ reopen: upkeep.reopen, store, ledgers, placeOf, tell: (key, text, about) => commands.tell(key, text, 'card', undefined, about), post: (channel, thread_ts, text) => postAsKage({ title: Title, bot, user }, channel, thread_ts, safeReply(text)).then(r => void ledgers.add('posted', [channel, r.ts, r.by, `${channel}:${thread_ts}`], 'notice:inbox-send')) })
const lost = lostMessages({ store, say: text => void owner.say(text) })
const inbox = hubInbox(store, source => limits.handled(source), lost)

const stalls = stallWatch()
const { deliver, stopThread, stop, stops, failed, gaveUp, closedTo, noteTrust } = threadControl({
  hide, NAME, store, runs, stalls, trust, d: () => d, sdk: () => sdk, kag: () => kag, limits: () => limits, retries: () => retries, ends: () => ends, schedules: () => schedules, ownerId: () => slack.ids.owner,
  topics: id => topics(id, Date.now(), hide), toSession: (key, task) => toSession(key, task), handed: t => handoff.handed(t), taskOver: (t, well) => taskOver(t, well), whereOf: t => whereOf(t), markFailed: t => slack.failed(t), say: text => owner.say(text), reopen: key => threadMeta.reopen(key), closedOnly: (key, t) => closedOnly(key, t),
})
const PROJECT = claudeProject(process.cwd()), topics = topicReader(PROJECT), previews = previewReader(PROJECT), faileds = failedReader(PROJECT)
const rotator = threadRotator({ project: PROJECT, limit: () => config.harness?.rotateTokens ?? 200_000, carry: () => ({ count: config.harness?.jobCarry ?? 5, chars: config.harness?.jobCarryChars ?? 500 }), idOf: k => d.idOf(k), hasTranscript: id => tmux.hasTranscript(id), ready: k => d.hasBackground(k) ? 'busy' : d.ready(k), reset: k => d.reset(k) })
const ends = turnEnds({ hide, over: (t, well) => taskOver(t, well), where: t => whereOf(t), mayStop: (by, key) => !!stops(by, key), wake: (key, task) => { if (toSession(key, task) === 'failed') failed(task) }, jobRan: (id, ok) => jobRan(store, id, ok, Date.now()), handed: t => handoff.handed(t), marks: { seen: t => slack.seen(t), cut: t => slack.cut(t), stopped: t => slack.stopped(t) }, posted: () => ledgers.text('posted'), tellOwner: text => void owner.say(text), note: (t, text) => sayStillOpen(t, text), say: (t, text) => sayInThread(`${t.meta.channel}:${t.meta.thread_ts}`, t, text) })
const turns = openTurns(store), seeQuiet = quietTurns(ends.quiet)
const handoff = sessionHandoff({
  closedTo: (key, task) => closedTo(key, task), limits: { hold: (...a) => limits.hold(...a), resume: (...a) => limits.resume(...a), delivered: (...a) => limits.delivered(...a) },
  noteTrust: (key, task) => noteTrust(key, task), rotate: (key, task) => rotator.before(key, task), dispatch: (key, task) => d.task(key, task, Date.now()), tracked: key => !!sdk && !onPane.has(key), turns, removeJob: id => { store.removeSchedule(id) },
  busy: key => d.ready(key) === 'busy', started: (key, task, busy) => runs.started(key, { ...task, waits: personWaits(task) }, senderOf(task), busy),
}), toSession = handoff.toSession
const { postNotice, sayInThread, sayStillOpen, dropped } = threadNotices({ hide, where: t => whereOf(t), title: Title, side: () => ({ bot, user, off: !!off }), say: text => owner.say(text), ledgers, emit: (key, kind, detail) => runs.emit(key, kind, detail), over: (t, well) => taskOver(t, well) })
const { blocked, closedTo: closedOnly, isClosed } = closedThreads({ hide, store, reset: key => d.reset(key), say: sayInThread, tellOwner: text => void owner.say(text) })
const jev = jevConfig(config.jev, secrets.jevKey)
const steps = hubSteps({ mode: () => config.trust?.steps ?? 'off', lines: () => trust.session.lines(), home: process.env.HOME!, ledgers })
if (jev && 'error' in jev) log(`jev is off: ${jev.error}`)
else if (jev) log(`jev checks ${jev.agents === 'all' ? 'every listed agent' : jev.agents.join(', ')} at threshold ${jev.threshold}`)

const profile = ownerProfile({ saved: store, say: (text, force) => owner.say(text, force) })
const google = startGoogle({ envFile: ENV_FILE, dir: DIR, config, connected: !!secrets.google?.refresh, saved: store, profile, say: text => owner.say(text) })
const { keepNote, calm } = appNotices({ config, store, notes, ledgers, hide })
const slackLink = { up: true }, { slack, bot, user, off } = await slackSide({ reach: slackReached, back: () => updates.restartToConnect(), setup, store, ledgers, dir: DIR, name: NAME, keep: keepNote, live: async () => { const { app, bot, user } = liveClients(() => store.hasChat(LOCAL_DM) ? keepNote : undefined); if (!slackHttp) await app.apps.connections.open()
return { bot, user, slack: await connectSlack({
  saved: store, catchUpMax: () => config.tripwires?.catchUpMax || 1000, dir: DIR, appToken: secrets.slack?.app ?? undefined, http: slackHttp, userToken: secrets.slack!.user!, bot, user, name: NAME, title: Title, askOtherAgents: asksOtherAgents(config), teammates: TEAMMATES, trusted: TRUSTED_PEOPLE, apps: TRUSTED_APPS,
  hub: { ownerSpoke: at => profile.spoke(at), deliver, stop, verdict: (id, behavior, always) => ownerVerdict(id, behavior, always), noted: text => notes.add(text, Date.now()), status: () => commands.status(), heard: m => schedules.heard(m), sent: (kind, channel) => ledgers.event(postEvent(kind, 'bot', channel)), channelPost: p => jobs.channelPost(p), channelCatchUp: h => { slackLink.up = true; jobs.channelCatchUp(h) }, channelGap: () => { slackLink.up = false; jobs.channelGap() },
    posted: () => ledgers.text('posted'), sessionOf: (c, lane) => rotator.sessionOf(sessionKey(c, { lane })), kageletsIn: (chat, thread) => kag.peopleIn(chat, thread), kageletAsk: (chat, thread, name, from, text) => kag.ask(chat, thread, name, from, text), ownerInbox: waitingInbox.act, mention: e => { const keep = mentionToKeep(ledgers.text('mentions', new Date(Date.now() - 3 * 86_400_000).toISOString()), e); if (keep) ledgers.add('mentions', keep) }, threadVerdict: threadVerdicts({ cards: () => [...deferred.open(Date.now()), ...live.open()], asked: thread => openWaiting(ledgers.text('waiting')).some(i => i.thread === thread), verdict: ownerVerdict }), lateWords: upkeep.lateWords, ownerAnswered: upkeep.ownerReplied, ownerWrote: (chat, thread, text) => { upkeep.ownerReplied(chat, thread); for (const k of kag.notes.wrote(kag.lanes(), chat, thread, text)) runs.emit(k, 'owner-note', `${text.length} characters`) }, ...inbox, sessionThreads: chat => store.sessionThreads(chat, 20) },
  jev: jev && !('error' in jev) ? jevCheck(jev) : undefined, ackWords: config.jev?.ackWords !== false,
  triage: jev && !('error' in jev) ? jevTriage(jev, (who, detail) => runs.emit(who, 'triage', detail)) : undefined,
  follow: { model: afk.model || DEFAULT_MODEL, saved: store },
  afk: afk.on === false ? undefined : { memory: memoryDirs(process.env.HOME!, ENV_FILE, harness).owner, model: afk.model || DEFAULT_MODEL, saved: store, zone: () => ownerZone(profile.get()), call: (reason: string) => callOwner(conn.call?.command, voice, reason, profile.get().facts.phone?.value), jev: jev && !('error' in jev) ? jevAfk(jev) : undefined },
}) } } })
const appOpen = appPresence(), hands = appHands({ ask: q => askSocket(HUB.sock, { ...q, ownerKey: OWNER_KEY }), inbox: (c, quote) => waitingInbox.actOn(c, quote), saved: store, present: appOpen.present, tell: (key, text, quote) => commands.tell(key, text, 'app', undefined, { quote }), start: (text, quote) => commands.start(text, quote) })
const { waha, waSay, appKeep, owner } = ownerOutlets({ config, secrets, Title, NAME, store, ledgers, notes, deferred, live, upkeep, appOpen, profile, slack, bot, off, keepNote, calm })
void prefillOwnerProfile(profile, { user, ownerId: slack.ids.owner, whatsapp: waha() })
setInterval(() => { profile.flush().catch(e => log('owner held lines not sent', e)) }, 60_000).unref()
function ownerVerdict(id: string, behavior: 'allow' | 'deny', always?: true, onComputer?: true): boolean {
  return upkeep.cardHeard(id, behavior, d.verdict(id, { type: 'verdict', request_id: id, behavior, ...onComputer && { onComputer } }) || answerCard(id, behavior, always, onComputer))
}
const waCardsOut = whatsappCards({ channel: () => config.owner?.channel, ...waSay && { say: waSay }, name: NAME, verdict: ownerVerdict })

importThreadsFile(store, `${DIR}/threads.json`, slack.ids.botDm)
void nameUnnamed(store, slack.placeOf)

const { key: OWNER_KEY, made: OWNER_KEY_IS_NEW } = ownerKey(DIR)
const tmux = paneRunner({ NAME, ENV_FILE, CLAUDE, CODE, config, ssm, SSM_SOCK, SSM_SHIM, OWNER_KEY, d: () => d, mem: () => MEM, placeOf, store })
const MEM = memoryDirs(process.env.HOME!, ENV_FILE, harness)
const recordCost = costRecorder(ledgers)
const { browser, BROWSER_BLOCK, SCREEN } = startBrowser({ dir: DIR, code: CODE, token: secrets.browserToken, browser: conn.browser, screen: config.screen })
const sdkLib = harness.runtime === 'tmux' ? undefined : await loadSdk()
const kag = hubKagelets({ hide, dir: DIR, kl, mem: MEM, store, ledgers, runs, title: Title, notify: (text, noted) => owner.say(text, false, noted), hasSdk: () => !!sdk,
  runNow: (id, now, lead) => schedules.runNow(id, now, lead), toSession: (key, task) => toSession(key, task), startError: () => d.lastStartError(), lanes: { busy: key => d.ready(key) === 'busy', last: key => runner.lastActivity(key), cut: key => void d.endThread(key, true) },
  idle: key => !isClosed(key) && d.ready(key) === 'ready' && d.startsNow(key, Date.now()), paused: now => limits.paused(now)?.until, tripwires: () => config.tripwires, readRoutes: () => config.dbRead?.routes ?? {}, openHome: off ? async (_, name) => appHomeLink(name) : homeThread({ title: Title, bot, user, ids: slack.ids }) })
const sessionOptions = (claude: string) => sdkSessionOptions({ code: CODE, ownMemory: MEM.own, pluginsOff: harness.pluginsOff, claude })
const asks = { on: calm.on, ...connectorAsks({ ledgers, saved: store, say: text => owner.say(text) }) }, needs = needsWatch({ asks, store, placeOf, shared: () => config.sharedTools ?? [], notify: t => owner.say(t), probesOn: () => tripwireCfg(config.tripwires ?? {}).on, ...sdkLib && { look: sdkLook(sdkLib.lib.query as Parameters<typeof sdkLook>[0], sessionOptions(sdkLib.claude)) } })
const reporter = config.report?.enabled !== false ? issueReporter({ code: CODE, repo: config.report?.repo ?? undefined, version: () => VERSION, perDay: config.report?.perDay ?? 3, names: slack.knownNames, redact: config.report?.redact }) : undefined
const ownFacts = ownFactSessions(store, kag.ownFactsOnly)
const ownToken = () => !!process.env.CLAUDE_CODE_OAUTH_TOKEN, runnerNow = runnerRecord(sdkLib ? 'sdk' : 'panes', ownToken)
const progress = progressLines({ on: calm.on, now: Date.now, edit: (channel, ts, text) => bot.chat.update({ channel, ts, text }), background: key => d.hasBackground(key) })
const sdk = sdkRunner({
  NAME, Title, DIR, CODE, ENV_FILE, PROJECT, OWNER_KEY, config, harness, kl, conn, store, ledgers, runs, trust, placeOf, deferred, live, ssm, SSM_SOCK, SSM_SHIM, keys, KEYS_SOCK, steps,
  slack, bot, user, off, MEM, kag, needs, ownFacts, ownToken, runnerNow, progress, calm, profile, google, upkeep, appKeep, owner, waCardsOut, hands, tmux, reporter, browser, BROWSER_BLOCK, SCREEN, recordCost,
  turns, ends, handoff, blocked, dropped, failed, noteOf: (why, t) => noteOf(why, t), sessionOptions, sdkLib, waSelf: () => waSelf,
  connectors: () => ({ github, meeting, sms, siri, replies, jobs, whereOf, waChat }), d: () => d, schedules: () => schedules, limits: () => limits, retries: () => retries, dreaming: () => dreaming,
})
kag.sync(Date.now())

const { runningAtStart, onPane, runner, d, adopt } = sessionDispatcher({
  DIR, CLAUDE, MAX, IDLE_MIN, OWNER_KEY_IS_NEW, store, ledgers, slack, handoff, sdk, tmux, ownFacts,
})
const noteOf = (why: Why, t: Task) => rerunNote(why, postedSince(ledgers.text('posted'), t, t.since ?? 0))
const scheduled = (id: string) => store.schedules().some(s => s.id === id), redeliver = (key: string, task: Task) => { const r = toSession(key, { ...task, replayed: true }); if (r === 'failed') failed(task); return r }
const limits = limitPause({
  store, log, event: detail => ledgers.event({ kind: 'limit', who: 'hub', trace: '', detail }), settle: (tasks, done) => { if (!done) turns.closed(tasks); retries.settled(tasks); kag.routes.settle(tasks, done); kag.needs.settle(tasks, done) },
  tellOwner: text => void owner.say(text), posted: () => ledgers.text('posted'), stop: (task, why) => why === 'limit' ? ends.cut([task], why) : gaveUp(task),
  end: key => d.end(key).filter(m => m.type === 'task'),
  defers: key => !!sdk && !onPane.has(key),
  notice: (t, text) => t.meta.channel === 'mac' ? void owner.say(ownerLines.turnUnfinished(t.meta.place, text)) : postNotice(`${t.meta.channel}:${t.meta.thread_ts}`, t, text, 'limit'),
  replay: r => replayOf(r.connector)?.(r.source, r.payload) ?? Promise.reject(new Error(`no ${r.connector} connector to replay through`)), scheduled, redeliver, handed: t => handoff.handed(t),
})
limits.restore()
const retries = lostRuns({ store, log, scheduled, redeliver, note: (_, t) => noteOf('offline', t), gone: (task, crashed) => { if (crashed) return gaveUp(task); ends.cut([task], 'failed'); if (task.job && !task.once) void owner.say(ownerLines.runLost(task.job, task.meta.place)) } })
adopt()
const pingThread = threadPing({ title: Title, bot, user, thread: key => store.conversation(key)?.conversation, posted: cells => ledgers.add('posted', cells, 'notice:ping') })
const inOwnerDm = (key: string) => store.conversation(key)?.conversation.chat === slack.ids.botDm, schedules = scheduler({ hide, store, failed, activeKagelet: kag.active, jobStateDir: `${DIR}/job-state`,
  soon: (fn, ms) => { setTimeout(() => { const now = Date.now(); if (!limits.draining(now)) fn(now) }, ms).unref() },
  deliver: kageletDeliver(kag.notes, toSession, kag.board),
  ready: key => d.ready(key),
  trusted: key => store.trust(key) === true, shared: () => config.sharedTools ?? [], job: { holds: k => d.hasBackground(k) ? 'work' : deferred.pending(k, Date.now()) ? 'card' : undefined, end: k => { if (!d.hasBackground(k)) d.reset(k) }, project: PROJECT, carryChars: () => config.harness?.jobCarryChars ?? 500, laneDefault: () => config.harness?.jobLaneDefault ?? true, freshEvery: () => config.harness?.jobFreshEvery ?? 20, quietTokens: () => config.harness?.jobQuietTokens ?? 80_000, carryCount: () => config.harness?.jobCarry ?? 5, posted: () => ledgers.text('posted'), catchUp: () => ({ hours: config.harness?.jobCatchUpHours ?? 12, staggerSeconds: config.harness?.jobCatchUpStaggerSeconds ?? 15 }) },
  ran: j => ledgers.add('runs', [j.id, j.key]), board: kag.jobGoals.board, held: jobBudget({ cap: () => config.jobs?.dailyUsd, costs: since => ledgers.text('costs', new Date(since).toISOString()), tell: t => void owner.say(t), store }).held,
  offline: () => !slackLink.up, tripwires: () => config.tripwires ?? {}, event: e => ledgers.event(e), owner: t => owner.say(t), pause: id => 'text' in jobHands({ action: 'pause', id }), waiting: (s, what, why) => askPausedJob(ledgers, s, what, why), unasked: s => closePausedJob(ledgers, s.key, s.id), askOpen: s => editedScriptAsked(ledgers, s), repairs: s => calm.on() && inOwnerDm(s.key), ping: async (s, text) => inOwnerDm(s.key) && calm.quiet(text) || pingThread(s.key, text, s.id),
})
importCrons(DIR, runningAtStart.size, schedules, t => void owner.say(t))

const { github, meeting, email, voice, siri, sms, replies, replayOf, jobs, clock, taskOver, whereOf, waChat } = startConnectors({ asks, off: () => !!off, appChat: words => commands.start(words), posted: (cells, kind) => ledgers.add('posted', cells, kind), cardOpen: key => deferred.pending(key, Date.now()), secrets, conn, store, slack, bot, ping: pingThread, say: owner.say, ownerAnswer: waCardsOut.answer, ownerSpoke: at => profile.spoke(at), NAME, CODE, DIR, d, inbox, deliver, placeOf, failed, emails: TEAMMATE_EMAILS, schedules, event: ledgers.event, ledgers, tripwires: config.tripwires, shared: () => config.sharedTools ?? [] })
listenForCommands(slack.transport, { user, team: slack.ids.team!, commands: COMMANDS, ledgers })

const jobHands = ownerJobs({ store, dir: DIR, jobs, tune: schedules.tune, unpaused: s => closePausedJob(ledgers, s.key, s.id) })
const digests = ownerDigests({ calm, edit: morningEdit({ dir: DIR, ledgers, store, hide, zone: () => ownerZone(profile.get()) }), pauseJob: id => 'text' in jobHands({ action: 'pause', id }), app: { zone: () => ownerZone(profile.get()), save: notes.add }, dir: DIR, ledgers, store, placeOf, costTracked: !!sdk, expireHours: () => config.waiting?.expireHours ?? 72, notify: t => owner.say(t), claudeLogin: () => readClaudeLogin({ dir: DIR, hasToken: !!secrets.claudeToken }) })
const dreaming = dreams({ dir: DIR, code: CODE, title: Title, botDm: slack.ids.botDm, mem: MEM, project: PROJECT, kagelets: kag.dir, kmem: kag.kmem, hasSdk: !!sdk, limits: () => ({ ...DREAM_LIMITS, ...config.dream }), trends: kag.trends, workResults: ghWorkResults(),
  store, ledgers, placeOf, paused: () => !!limits.paused(), quiet: now => d.quietEverywhere(now), off: now => offHours(profile.get(), now), deliver, toSession, startFresh: key => { if (d.ready(key) === 'ready') d.reset(key) } })
const updates = hubUpdates({ code: CODE, dir: DIR, ledgers, quiet: now => d.quietEverywhere(now) && !limits.paused(now), waitsFor: now => [...d.unquiet(now).map(u => `${logKey(u.key)} is ${u.why}`), ...limits.paused(now) ? ['the usage limit pause'] : []].join(', '), notify: t => owner.say(t) })
const VERSION = updates.VERSION

const doctor = selfCheck({ code: CODE, store, ledgers, say: t => owner.say(t), reporter, failureRepeats: config.report?.failureRepeats ?? 3 })
runJobs(hubClocks({
  hide, HUB, DIR, CODE, OWNER_KEY, TEAMMATES, config, conn, store, ledgers, notes, deferred, owner, appKeep, google, kag, needs, d, onPane, sdk, progress,
  seeQuiet, limits, retries, schedules, jobs, clock, whereOf, failed, digests, dreaming, updates, doctor,
}), stalls)

let waSelf: string | undefined
const refreshWaSelf = () => { const at = waha(); if (at) void wahaSelf(at.url, at.key).then(id => { waSelf = id ?? waSelf }) }
refreshWaSelf()
const threadMeta = hubThreadMeta({ DIR, PROJECT, store, ledgers, d, stopThread, ownerChat: () => { refreshWaSelf(); return waSelf } })
const commands = ownerCommands({ hide, zone: () => ownerZone(profile.get()), d, store, ledgers, limits, MAX, placeOf, closedTo, noteTrust, accepted: handoff.accepted, failed, dropRelay: key => { ssm.drop(key); keys.drop(key) }, botDm: slack.ids.botDm, post: slack.say, deliver, newId: randomUUID, mainPlace: `DM with ${Title}`, dir: DIR })
const agents = agentCommands({ hide, lost: () => lostWhilePaused({ limits }), place: key => store.conversation(key)?.place, ownerId: () => slack.ids.owner, newId: randomUUID, deliver, failed })
openAppSocket({
  HUB, DIR, CODE, ENV_FILE, PROJECT, OWNER_KEY, config, secrets, conn, waha, slack, off, health, d, store, ledgers, deferred, live, notes, keepNote, owner, appKeep, appOpen, hands, waitingInbox,
  commands, agents, threadMeta, stopThread, failed, topics, previews, faileds, sessionKeys, placeOf, ownerVerdict, google, profile, browser, kag, github, voice, email, jobs, replies, jobHands, limits, runnerNow, trust, updates,
})

await slack.start()
try { for (const f of sweepKeptCopies(ENV_FILE)) log(`deleted ${f}, 7 days after it was kept`) } catch (e) { log(`could not sweep old settings files: ${e}`) }
startupNotes({ dir: DIR, code: CODE, version: VERSION, envFile: ENV_FILE, store, say: owner.say, tokens: off ? {} : { user: secrets.slack?.user, bot: secrets.slack?.bot } })
store.prune(Date.now() - INBOX_KEPT_MS)
kag.routes.replay(Date.now()); kag.needs.replay(Date.now())
recover({ started: STARTED, store, turns, limits, retries, ends, lost, replayOf, send: toSession, now: Date.now(), known: key => !!d.resumable(key) && tmux.hasTranscript(d.idOf(key)!), note: (_, t, since) => listed(postedSince(ledgers.text('posted'), t, since)) })
log(off ? `listening as ${slack.botUser} (@${NAME}) in the app, with no Slack; up to ${MAX} sessions` : `listening as ${slack.botUser} (@${NAME}) over ${slackHttp ? 'HTTP' : 'Socket Mode'} for ${slack.ownerName} ${slack.ids.owner}; up to ${MAX} sessions; teammates ${TEAMMATES.join(',') || 'none'}`)
