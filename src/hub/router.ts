#!/usr/bin/env node
import { lowDiskClock } from '../runtime/low-disk-clock.ts'
import { startForPhones } from './phones-up.ts'
import { rebuildPage, reloadApp } from './app-reload.ts'
import { computerFacts } from '../runtime/computer-facts.ts'
import { spawn } from 'node:child_process'
import { whatsappCards } from './whatsapp-cards.ts'
import { appPresence } from '../runtime/app-presence.ts'
import { appKept } from './app-keep.ts'
import { callOwner, callPerson } from './phone-owner.ts'
import { offHours, ownerZone } from '../core/owner-profile.ts'
import { appSettings, isNewInstall } from './app-settings.ts'
import { ownerLine, ownerProfile, prefillOwnerProfile } from './owner-profile.ts'
import { claimHub, exitOnSignals, importCrons, importThreadsFile, nameUnnamed, startupNotes } from './startup.ts'
import { wahaUrl } from '../connectors/whatsapp.ts'
import { wahaSelf, wahaToOwner } from '../connectors/whatsapp-owner.ts'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import { connectorSetupRows, load, slackReached } from './config.ts'
import { connectFlow } from './connect-oauth.ts'
import { appSavers } from './option-save.ts'
import { smsCheck } from '../connectors/sms-send.ts'
import { checkSlackToken } from '../runtime/slack-scopes.ts'
import { connectorFacts } from './connector-facts.ts'
import { withCan } from './connector-can.ts'
import { whatsappLink } from './whatsapp-link.ts'
import { liveGithubSetup } from './connect-github.ts'
import { startGoogle } from './google-start.ts'
import { log, logKey, tapLog } from '../runtime/log.ts'
import { connectorHealth } from '../core/connector-health.ts'
import { listenForCommands } from '../connectors/slack/commands.ts'
import { connectSlack } from '../connectors/slack/connect.ts'
import { slackSide, slackSignIn } from './slack-side.ts'
import { LOCAL_DM, SLACK_OFF } from '../core/slack-setup.ts'
import { appHomeLink } from '../core/conversations.ts'
import { jevAfk, jevCheck, jevTriage } from '../connectors/jev.ts'
import { jevConfig } from '../core/jev.ts'
import { hubSteps } from '../runtime/step-gate.ts'
import { memoryDirs, sandboxed } from '../core/guards.ts'
import { protectConfig } from '../runtime/path-guards.ts'
import { stopLine, stopReply, threadRows, topicOf } from '../core/board.ts'
import { eraseThread, threadMeta as threadMetaStore } from '../runtime/thread-meta.ts'
import { modelFor, placeFor, sessionKey, type Conversation, type Lane } from '../core/conversations.ts'
import { markDelivered, type ThreadMark } from '../core/thread-delta.ts'
import { senderOf, whatStops } from '../core/gate.ts'
import { readRoutesFor } from './read-routes.ts'
import { asksOtherAgents, foreignAgentTags } from '../core/agents.ts'
import { Dispatcher, mixRunners, startFailedNote } from '../core/sessions.ts'
import { scheduleRowsIn } from '../runtime/schedule-list.ts'
import { kageletListRows, kageletsDir, readKagelets } from '../runtime/kagelets/files.ts'
import { savedThreadsIn } from '../runtime/thread-list.ts'
import { hubFiles, setKey, sweepKeptCopies } from '../runtime/config-files.ts'
import { configWatcher } from '../runtime/config-watch.ts'
import { DEFAULT_MODEL } from '../core/config.ts'
import type { Task } from '../core/task.ts'
import { quotedLine } from '../core/text.ts'
import type { ToSession } from '../runtime/protocol.ts'
import { homeThread, postAsKage, sessionTools, threadPing } from '../runtime/kage-tools.ts'
import { scheduler } from '../runtime/scheduler.ts'
import { runJobs } from '../runtime/jobs.ts'
import { stallWatch } from '../runtime/stalls.ts'
import { personWaits, saysLate } from '../core/person-waits.ts'
import { mcpStatus, needsWatch, sdkLook } from '../runtime/job-needs.ts'
import { jobRan, monitorHealth, sentToKagelet } from '../runtime/monitor-health.ts'
import { messageSearch } from '../runtime/message-search.ts'
import { hubPermissions } from './permissions.ts'
import { tripwireCfg } from '../runtime/probe-jobs.ts'
import { sdkSessions } from '../runtime/sdk-sessions.ts'
import { answerDeferred, deferredApprovals, liveApprovals } from '../runtime/deferred-approvals.ts'
import { ownerNotes } from '../runtime/owner-notes.ts'
import { runnerRecord } from '../core/runner-health.ts'
import { failedReader, previewReader, topicReader } from '../runtime/topics.ts'
import { cardVerdictCells } from '../core/held-review.ts'
import { threadVerdicts } from '../core/thread-answer.ts'
import { limitPause } from '../runtime/limit-pause.ts'
import { cutLine } from '../core/unfinished.ts'
import { asCounted, listed, postedSince, rerunNote, type Why } from '../core/rerun.ts'
import { hubInbox, recover, sessionHandoff } from './handoff.ts'
import { lostMessages, lostRuns } from '../runtime/lost-runs.ts'
import { findPlugin, ssmRelay } from '../runtime/ssm-relay.ts'
import { keyProxy } from '../runtime/key-proxy.ts'
import { trustFor } from './trust.ts'
import { listenForSessions, restoreHolds, routeReply } from '../runtime/session-link.ts'
import { fastForward } from '../runtime/self-update.ts'
import { ownerKey, readToken } from '../runtime/owner-key.ts'
import { cardList, chatReader, masker, noteList } from '../runtime/chat-page.ts'
import { kageletInfo, spendNow } from '../runtime/app-details.ts'
import { openStore } from '../runtime/store.ts'
import { costRecorder, openLedgers, runEvents } from '../runtime/ledger.ts'
import { ownFactSessions } from '../runtime/own-fact-sessions.ts'
import { ownerClaude } from '../runtime/owner-claude.ts'
import { limitsOrTell, ownerLimits } from '../runtime/owner-limits.ts'
import { readClaudeLogin } from '../runtime/claude-login.ts'
import { EVENT_DAYS } from '../core/events.ts'
import { claudeProject, tmuxPanes } from '../runtime/tmux-panes.ts'
import { readCommand } from '../runtime/kagelets/manager.ts'
import { kageletDeliver } from '../runtime/kagelets/notes.ts'
import { rotate } from '../runtime/hub-log.ts'
import { hubKagelets } from './kagelets.ts'
import { startBrowser } from './browser-start.ts'
import { loadSdk, sdkSessionOptions } from './sdk-setup.ts'
import { ownerCommands } from './owner-commands.ts'
import { relayRules } from './relay-rules.ts'
import { turnReplies } from '../connectors/siri.ts'
import { startConnectors } from './connectors.ts'
import { hubUpdates } from './updates.ts'
import { ownerDigests } from './owner-digests.ts'
import { appHands } from './app-hands.ts'
import { askSocket } from '../runtime/hub-client.ts'
import { ownerInbox } from './inbox.ts'
import { calmNotices } from './calm.ts'
import { connectorAsks } from './connector-asks.ts'
import { progressLines } from './progress.ts'
import { safeReply } from '../core/outbound.ts'
import { dreams } from './dreams.ts'
import { mentionToKeep } from '../core/mentions.ts'
import { DREAM_KEY, DREAM_LIMITS, flagRow, type DreamSend } from '../core/dream.ts'
import { INBOX_KEPT_MS, openTurns } from '../runtime/open-turns.ts'
import { quietTurns } from '../core/quiet-turns.ts'
import { threadNotices } from './thread-notices.ts'
import { turnEnds } from './turn-ends.ts'
import { closedThreads } from '../runtime/closed-threads.ts'
import { threadRotator } from '../runtime/thread-rotate.ts'
import { startTelemetry } from './telemetry.ts'
import { noticeOf, ownerLines } from '../core/messages.ts'
import { postEvent } from '../core/post-kinds.ts'
import { answersInThread } from '../core/blocks.ts'
import { approvalPreview } from '../core/preview.ts'
import { handledRows } from '../core/handled.ts'
import { waitingUpkeep } from './waiting-upkeep.ts'
import { answeredAsk, cardPosted, openWaiting, lately, waitingRows } from '../core/ledgers.ts'
import { ghIssueLinks, ghWorkResults, issueReporter } from '../runtime/issue-report.ts'
import { ownerJobs } from './owner-jobs.ts'
import { askPausedJob, closePausedJob } from './paused-job-asks.ts'
import { jobBudget } from './job-budget.ts'
import { selfCheck } from './self-check.ts'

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

const starters = new Map<string, string>(), stalls = stallWatch()
const deliver = (c: Conversation, task: Task, place: string, lane: Lane = 'main', by?: string) => {
  const key = sessionKey(c, { lane })
  if (by && !d.idOf(key) && !starters.has(key)) starters.set(key, by)
  store.seen(key, c, place, Date.now())
  if (!store.topic(key)) { const existing = d.idOf(key); const topic = (existing ? topics(existing) : undefined) ?? topicOf(task.content); if (topic) store.setTopic(key, topic) }
  const was = d.idOf(key)
  const r = toSession(key, saysLate(task, Date.now(), stalls.asleep))
  log(`task for ${place} (${logKey(key)}): ${task.fromOwner ? 'from the owner' : 'not from the owner'}${task.scheduled ? ', scheduled' : ''}, ${was && was === d.idOf(key) ? 'resumes its session' : 'new session'}`)
  return r
}
function stopThread(key: string, cut: boolean): string {
  const now = Date.now(), held = limits.drop(key)
  const end = (k: string) => {
    kag.incidents.stopped(k, runs.of(k)?.trace); const r = d.endThread(k, cut)
    if ('ok' in r) runs.end(k, 'cut: stopped')
    const retrying = retries.stopped(k, !('ok' in r && r.ending)), dropped = [...('ok' in r ? r.dropped.filter((m): m is Task => m.type === 'task') : []), ...retrying]
    if (dropped.length) limits.turn(k, dropped, undefined, now)
    ends.cut(dropped, 'stopped')
    return { r: retrying.length && !('ok' in r) ? { ok: true as const, dropped: [] } : r, dropped: dropped.length }
  }
  const lanes = d.lanesOf(key).map(end).filter(l => 'ok' in l.r)
  const { r, dropped } = end(key); ends.cut(held, 'stopped')
  const let_go = dropped + held.length + lanes.reduce((n, l) => n + l.dropped, 0)
  const laneEnding = lanes.some(l => 'ok' in l.r && l.r.ending)
  const main = 'ok' in r ? { ...r, ...(laneEnding && { ending: true as const }), dropped: let_go }
    : lanes.length || held.length ? { ok: true as const, ...(laneEnding && { ending: true as const }), dropped: let_go } : r
  return stopLine(main, schedules.list(key).map(s => s.prompt.slice(0, 60)), lanes.length)
}
const PROJECT = claudeProject(process.cwd()), topics = topicReader(PROJECT), previews = previewReader(PROJECT), faileds = failedReader(PROJECT)
const rotator = threadRotator({ project: PROJECT, limit: () => config.harness?.rotateTokens ?? 200_000, carry: () => ({ count: config.harness?.jobCarry ?? 5, chars: config.harness?.jobCarryChars ?? 500 }), idOf: k => d.idOf(k), hasTranscript: id => tmux.hasTranscript(id), ready: k => d.hasBackground(k) ? 'busy' : d.ready(k), reset: k => d.reset(k) })
const stops = (by: string, key: string) => whatStops(by, slack.ids.owner, starters, key, () => !!sdk?.endsOnly(key, by))
const ends = turnEnds({ over: (t, well) => taskOver(t, well), where: t => whereOf(t), mayStop: (by, key) => !!stops(by, key), wake: (key, task) => { if (toSession(key, task) === 'failed') failed(task) }, jobRan: (id, ok) => jobRan(store, id, ok, Date.now()), handed: t => handoff.handed(t), marks: { seen: t => slack.seen(t), cut: t => slack.cut(t), stopped: t => slack.stopped(t) }, posted: () => ledgers.text('posted'), tellOwner: text => void owner.say(text), note: (t, text) => sayStillOpen(t, text), say: (t, text) => sayInThread(`${t.meta.channel}:${t.meta.thread_ts}`, t, text) })
const turns = openTurns(store), seeQuiet = quietTurns(ends.quiet)
const handoff = sessionHandoff({
  closedTo: (key, task) => closedTo(key, task), limits: { hold: (...a) => limits.hold(...a), resume: (...a) => limits.resume(...a), delivered: (...a) => limits.delivered(...a) },
  noteTrust: (key, task) => noteTrust(key, task), rotate: (key, task) => rotator.before(key, task), dispatch: (key, task) => d.task(key, task, Date.now()), tracked: key => !!sdk && !onPane.has(key), turns, removeJob: id => { store.removeSchedule(id) },
  busy: key => d.ready(key) === 'busy', started: (key, task, busy) => runs.started(key, { ...task, waits: personWaits(task) }, senderOf(task), busy),
}), toSession = handoff.toSession
const { postNotice, sayInThread, sayStillOpen, dropped } = threadNotices({ where: t => whereOf(t), title: Title, side: () => ({ bot, user, off: !!off }), say: text => owner.say(text), ledgers, emit: (key, kind, detail) => runs.emit(key, kind, detail), over: (t, well) => taskOver(t, well) })
const { blocked, closedTo: closedOnly, isClosed } = closedThreads({ store, reset: key => d.reset(key), say: sayInThread, tellOwner: text => void owner.say(text) })
const noteTrust = (key: string, t: Task) => (trust.heard(key, t), t.need || store.noteTask(key, senderOf(t) === 'owner', key in d.saved()))
const jev = jevConfig(config.jev, secrets.jevKey)
const steps = hubSteps({ mode: () => config.trust?.steps ?? 'off', lines: () => trust.session.lines(), home: process.env.HOME!, ledgers })
if (jev && 'error' in jev) log(`jev is off: ${jev.error}`)
else if (jev) log(`jev checks ${jev.agents === 'all' ? 'every listed agent' : jev.agents.join(', ')} at threshold ${jev.threshold}`)

const profile = ownerProfile({ saved: store, say: (text, force) => owner.say(text, force) })
const google = startGoogle({ envFile: ENV_FILE, dir: DIR, config, connected: !!secrets.google?.refresh, saved: store, profile, say: text => owner.say(text) })
const keepNote = (text: string) => { const kept = notes.add(text, Date.now()); if (kept) ledgers.event(postEvent(`notice:${noticeOf(text)}`, 'owner', 'app')); return kept }
const calm = calmNotices({ saved: store, on: () => config.owner?.notices !== 'all', now: Date.now, logged: (what, reach) => ledgers.event(postEvent(`notice:${what}`, reach, 'quiet')) })
const slackLink = { up: true }, { slack, bot, user, off } = await slackSide({ reach: slackReached, back: () => updates.restartToConnect(), setup, store, ledgers, dir: DIR, name: NAME, keep: keepNote, live: async () => { const { app, bot, user } = liveClients(() => store.hasChat(LOCAL_DM) ? keepNote : undefined); if (!slackHttp) await app.apps.connections.open()
return { bot, user, slack: await connectSlack({
  saved: store, catchUpMax: () => config.tripwires?.catchUpMax || 1000, dir: DIR, appToken: secrets.slack?.app ?? undefined, http: slackHttp, userToken: secrets.slack!.user!, bot, user, name: NAME, title: Title, askOtherAgents: asksOtherAgents(config), teammates: TEAMMATES, trusted: TRUSTED_PEOPLE, apps: TRUSTED_APPS,
  hub: { ownerSpoke: at => profile.spoke(at), deliver, stop: (c, cut, by) => {
      const key = sessionKey(c, { lane: 'main' })
      return stopReply(stops(by, key), cut, () => stopThread(key, cut), () => !!sdk?.endOwnTurn(key, by))
    }, verdict: (id, behavior, always) => ownerVerdict(id, behavior, always), noted: text => notes.add(text, Date.now()), status: () => commands.status(), heard: m => schedules.heard(m), sent: (kind, channel) => ledgers.event(postEvent(kind, 'bot', channel)), channelPost: p => jobs.channelPost(p), channelCatchUp: h => { slackLink.up = true; jobs.channelCatchUp(h) }, channelGap: () => { slackLink.up = false; jobs.channelGap() },
    posted: () => ledgers.text('posted'), sessionOf: (c, lane) => rotator.sessionOf(sessionKey(c, { lane })), kageletsIn: (chat, thread) => kag.peopleIn(chat, thread), kageletAsk: (chat, thread, name, from, text) => kag.ask(chat, thread, name, from, text), ownerInbox: waitingInbox.act, mention: e => { const keep = mentionToKeep(ledgers.text('mentions', new Date(Date.now() - 3 * 86_400_000).toISOString()), e); if (keep) ledgers.add('mentions', keep) }, threadVerdict: threadVerdicts({ cards: () => [...deferred.open(Date.now()), ...live.open()], asked: thread => openWaiting(ledgers.text('waiting')).some(i => i.thread === thread), verdict: ownerVerdict }), lateWords: upkeep.lateWords, ownerAnswered: upkeep.ownerReplied, ownerWrote: (chat, thread, text) => { upkeep.ownerReplied(chat, thread); for (const k of kag.notes.wrote(kag.lanes(), chat, thread, text)) runs.emit(k, 'owner-note', `${text.length} characters`) }, ...inbox, sessionThreads: chat => store.sessionThreads(chat, 20) },
  jev: jev && !('error' in jev) ? jevCheck(jev) : undefined, ackWords: config.jev?.ackWords !== false,
  triage: jev && !('error' in jev) ? jevTriage(jev, (who, detail) => runs.emit(who, 'triage', detail)) : undefined,
  follow: { model: afk.model || DEFAULT_MODEL, saved: store },
  afk: afk.on === false ? undefined : { memory: memoryDirs(process.env.HOME!, ENV_FILE, harness).owner, model: afk.model || DEFAULT_MODEL, saved: store, zone: () => ownerZone(profile.get()), call: (reason: string) => callOwner(conn.call?.command, voice, reason, profile.get().facts.phone?.value), jev: jev && !('error' in jev) ? jevAfk(jev) : undefined },
}) } } })
const waOn = config.connectors?.whatsapp?.on !== false && !!secrets.waha?.WAHA_API_KEY, waSay = waOn ? wahaToOwner(wahaUrl(config.connectors?.whatsapp?.wahaUrl), secrets.waha!.WAHA_API_KEY!, Title, NAME) : undefined
const appOpen = appPresence(), hands = appHands({ ask: q => askSocket(HUB.sock, { ...q, ownerKey: OWNER_KEY }), inbox: (c, quote) => waitingInbox.actOn(c, quote), saved: store, present: appOpen.present, tell: (key, text, quote) => commands.tell(key, text, 'app', undefined, { quote }), start: (text, quote) => commands.start(text, quote) })
const appKeep = appKept({ channel: () => config.owner?.channel, present: appOpen.present, away: () => !!slack.afk?.away(), now: Date.now, open: id => [...deferred.open(Date.now()), ...live.open()].some(c => c.id === id), post: text => slack.notifyOwner(text, false), pending: { load: () => (store.load('app-kept-notes') ?? []) as { at: number; text: string }[], save: list => store.save('app-kept-notes', list.length ? list : undefined) },
  save: keepNote })
appKeep.restore(config.owner?.channel !== 'app' || off ? [] : deferred.open(Date.now()).filter(c => !cardPosted(ledgers.text('posted'), c.id)).map(c => ({ id: c.id, post: async () => {
  await upkeep.postKept({ id: c.id, tool: c.tool, preview: approvalPreview(c.tool, c.input) }, slack.ids.botDm, text => bot.chat.postMessage({ channel: slack.ids.botDm, text }))
} })))
const owner = ownerLine(profile, { quiet: calm.quiet, pick: () => !off ? config.owner?.channel : config.owner?.channel === 'whatsapp' && waSay ? 'whatsapp' : 'app', slack: slack.notifyOwner, app: off ? { holds: () => true, keep: keepNote } : { holds: appKeep.holds, keep: appKeep.note }, ...waSay && { whatsapp: waSay }, onWhatsapp: text => { notes.add(text, Date.now()); ledgers.event(postEvent(`notice:${noticeOf(text)}`, 'owner', 'whatsapp')) } })
void prefillOwnerProfile(profile, { user, ownerId: slack.ids.owner, whatsapp: waOn ? { url: wahaUrl(config.connectors?.whatsapp?.wahaUrl), key: secrets.waha!.WAHA_API_KEY! } : undefined })
setInterval(() => { profile.flush().catch(e => log('owner held lines not sent', e)) }, 60_000).unref()
function ownerVerdict(id: string, behavior: 'allow' | 'deny', always?: true, onComputer?: true): boolean {
  return upkeep.cardHeard(id, behavior, d.verdict(id, { type: 'verdict', request_id: id, behavior, ...onComputer && { onComputer } }) || answerCard(id, behavior, always, onComputer))
}
const waCardsOut = whatsappCards({ channel: () => config.owner?.channel, ...waSay && { say: waSay }, name: NAME, verdict: ownerVerdict })

importThreadsFile(store, `${DIR}/threads.json`, slack.ids.botDm)
void nameUnnamed(store, slack.placeOf)

const { key: OWNER_KEY, made: OWNER_KEY_IS_NEW } = ownerKey(DIR)
const tmux = tmuxPanes({
  name: NAME, envFile: ENV_FILE, claude: CLAUDE,
  settings: () => ({ autoMemoryDirectory: MEM.own, ...protectConfig(ENV_FILE, CODE, undefined, config.harness?.sandbox === true) }),
  ssm: { sock: SSM_SOCK, shim: SSM_SHIM, issue: key => ssm.issue(key), drop: key => ssm.drop(key) },
  ownerKey: OWNER_KEY,
  idOf: key => d.idOf(key),
  placeOf,
  onStart: () => store.saveSessions(d.saved()),
})
const MEM = memoryDirs(process.env.HOME!, ENV_FILE, harness)
const recordCost = costRecorder(ledgers)
const { browser, BROWSER_BLOCK, SCREEN } = startBrowser({ dir: DIR, code: CODE, token: secrets.browserToken, browser: conn.browser, screen: config.screen })
const sdkLib = harness.runtime === 'tmux' ? undefined : await loadSdk()
const kag = hubKagelets({ dir: DIR, kl, mem: MEM, store, ledgers, runs, title: Title, notify: (text, noted) => owner.say(text, false, noted), hasSdk: () => !!sdk,
  runNow: (id, now, lead) => schedules.runNow(id, now, lead), toSession: (key, task) => toSession(key, task), startError: () => d.lastStartError(), lanes: { busy: key => d.ready(key) === 'busy', last: key => runner.lastActivity(key), cut: key => void d.endThread(key, true) },
  idle: key => !isClosed(key) && d.ready(key) === 'ready' && d.startsNow(key, Date.now()), paused: now => limits.paused(now)?.until, tripwires: () => config.tripwires, readRoutes: () => config.dbRead?.routes ?? {}, openHome: off ? async (_, name) => appHomeLink(name) : homeThread({ title: Title, bot, user, ids: slack.ids }) })
const sessionOptions = (claude: string) => sdkSessionOptions({ code: CODE, ownMemory: MEM.own, pluginsOff: harness.pluginsOff, claude })
const asks = { on: calm.on, ...connectorAsks({ ledgers, saved: store, say: text => owner.say(text) }) }, needs = needsWatch({ asks, store, placeOf, shared: () => config.sharedTools ?? [], notify: t => owner.say(t), probesOn: () => tripwireCfg(config.tripwires ?? {}).on, ...sdkLib && { look: sdkLook(sdkLib.lib.query as Parameters<typeof sdkLook>[0], sessionOptions(sdkLib.claude)) } })
const reporter = config.report?.enabled !== false ? issueReporter({ code: CODE, repo: config.report?.repo ?? undefined, version: () => VERSION, perDay: config.report?.perDay ?? 3, names: slack.knownNames, redact: config.report?.redact }) : undefined
const ownFacts = ownFactSessions(store, kag.ownFactsOnly)
const ownToken = () => !!process.env.CLAUDE_CODE_OAUTH_TOKEN, runnerNow = runnerRecord(sdkLib ? 'sdk' : 'panes', ownToken)
const progress = progressLines({ on: calm.on, now: Date.now, edit: (channel, ts, text) => bot.chat.update({ channel, ts, text }), background: key => d.hasBackground(key) }), sdk = sdkLib ? sdkSessions({
  sdk: sdkLib.lib, onRun: runnerNow.see, ownToken,
  deferred, live, onReached: tasks => turns.reached(tasks),
  hub: () => d,
  tools: (key, send, approve, turn) => sessionTools({
    calm, onAck: (channel, ts, text) => progress.acked(key, channel, ts, text), onChange: progress.changed, waSelf: () => waSelf, profile, google: google.api, title: Title, bot, user, owner: () => slack.ids.owner, botDm: () => slack.ids.botDm, dir: DIR, ledgers, send, memory: MEM, turn, cardOut: waCardsOut.send, cardPosted: upkeep.cardPosted, markHandled: upkeep.mark, slack: !off, appHolds: off ? () => true : appKeep.holds, appLater: off ? () => {} : appKeep.card,
    schedules: { add: j => jobs.add(key, j, Date.now()), remove: id => jobs.remove(key, id), removeAnywhere: jobs.removeAnywhere, list: () => schedules.list(key), hookUrl: id => jobs.hookUrl(id), tune: (id, t) => schedules.tune(key, id, t, Date.now()), restore: id => jobs.swaps.restore(key, id, Date.now()), move: (id, to) => schedules.move(key, id, to, Date.now()), measures: kag.jobGoals }, ownerChannel: () => off ? undefined : config.owner?.channel, tellOwner: text => void owner.say(ownerLines.privateNote(turn().length ? whereOf(turn().at(-1)!) : placeOf(key), text)),
    afk: slack.afk?.command,
    follow: slack.follow, waChat: waChat(key),
    settings: { set: (key, value) => setKey(ENV_FILE, key, value) }, app: hands,
    kagelet: key.split('#side-kagelet-')[1], handedOnly: () => kag.handedOnly(key), dreaming: key.split('#side-kdream-')[1], kageletMemory: kag.kmem, ...key === DREAM_KEY ? { dreamLessons: (a: DreamSend) => dreaming.lessons(a) } : !key.includes('#side-') && { flagKnowledge: f => ledgers.add('flags', flagRow(randomUUID().slice(0, 8), key, f)) },
    browser: browser && { call: browser.call, block: BROWSER_BLOCK },
    ...reporter && { report: reporter }, issueLinks: ghIssueLinks(), tagWaits: () => !!github?.tagWaits(key),
    foreignAgents: () => asksOtherAgents(config) ? [] : foreignAgentTags(slack.ids.apps ?? [], slack.ids.owner),
    meetbot: meeting && { join: meeting.join }, sms: sms?.campaigns, screen: SCREEN,
    ...conn.call?.command && { phone: { people: () => conn.call?.people ?? [], ownerJob: (id: string) => store.schedules().some(j => j.id === id && (j.byOwner || j.fromOwner)), dial: (who: string, reason: string) => callPerson(conn.call?.command, who, reason) } },
    dbRead: { command: () => readCommand(kl.dbRead?.command ?? undefined, store, key.split('#side-kagelet-')[1] ?? ''), maxRows: kl.dbRead?.maxRows || 200 }, ...readRoutesFor(key, config),
    kagelets: { list: () => kag.manager.list(Date.now()), manage: (a, ask) => kag.manager.manage(a, Date.now(), ask) }, approve,
    event: (kind, detail) => runs.emit(key, kind, detail), trust: trust.session,
    onReport: r => { schedules.reported(key); kag.routes.reported(key, r) }, message: (to, text) => kag.routes.message(key, to, text), toManager: needs => kag.needs.add(key, key.split('#side-kagelet-')[1] ?? '', needs, Date.now()), tellKagelet: kag.tellFrom(key),
  }),
  hasTranscript: tmux.hasTranscript, project: PROJECT, trustedNow: person => (slack.ids.trusted ?? []).includes(person),
  toHub: (key, m, read) => routeReply(key, m, replies, read), ownerIds: [slack.ids.owner, slack.ids.botDm],
  options: sessionOptions(sdkLib.claude),
  onMcp: q => { if (needs.watching()) void mcpStatus(q).then(needs.seen).catch(e => log('mcp status failed', e)) },
  ownerMemory: MEM.owner, ownMemory: MEM.own, sharedTools: config.sharedTools,
  envFile: ENV_FILE,
  codeDir: CODE, readToken: readToken(OWNER_KEY), sandbox: owner => sandboxed(config.harness?.sandbox, owner), commandOutput: () => config.harness?.commandOutputChars, compactTokens: () => config.harness?.compactTokens,
  ssm: { sock: SSM_SOCK, shim: SSM_SHIM, issue: (key, owner) => ssm.issue(key, owner), drop: key => ssm.drop(key) }, steps,
  keys: { sock: KEYS_SOCK, issue: (key, owner) => keys.issue(key, owner), drop: key => keys.drop(key) }, silent: runs.silent,
  onStart: () => store.saveSessions(d.saved()), ownerLimits: limitsOrTell(() => ownerLimits(process.cwd()), text => void owner.say(text)), lean: ownFacts => ownFacts ? ownerClaude(process.env, process.cwd()) : harness.leanSessions === false ? undefined : ownerClaude(),
  onCheckAnswer: (key, id, at) => schedules.answered(key, id, at),
  onResult: (key, total, resumed, limited, error, tokens, turn) => {
    let estimated = false; const usd = recordCost(key, total, resumed, tokens, d.idOf(key), () => { estimated = true }) ?? 0, transcript = d.idOf(key) ? `${PROJECT}/${d.idOf(key)}.jsonl` : ''
    if (turn) runs.result(key, { ...turn, estimated }); kag.routes.ended(key, usd, transcript, Date.now(), limited, error)
    void progress.ended(key); siri?.ended(key, () => turnReplies(transcript), { limited, failed: !!error })
  },
  budgetOf: kag.budgetOf,
  modelOf: key => modelFor(key, config.harness?.jobModel, k => k.includes('#side-kdream-') ? DEFAULT_MODEL : k.startsWith('voice:') && config.connectors?.voice?.model ? config.connectors.voice.model : kag.modelOf(k), id => store.schedules().find(s => s.id === id)?.model),
  onBlocked: blocked, onDropped: dropped,
  onTurn: (key, tasks, limit, done) => limits.turn(key, tasks, limit, Date.now(), done), onEnded: (tasks, unsaid, unreplied, dropped) => { turns.closed(tasks); ends.ended(tasks, unsaid, unreplied, dropped); retries.settled(tasks) }, onLost: (key, tasks) => { retries.add(key, tasks, Date.now()); turns.closed(tasks) }, onExit: key => (runs.end(key, 'cut: the process ended'), void progress.ended(key)), onRerun: (key, cut, unread) => handoff.handBack(key, [...cut.map(t => asCounted(t, noteOf('exit', t), 'exit')), ...unread]).forEach(failed), onCut: (tasks, why, cause) => { turns.closed(tasks); retries.settled(tasks); ends.cut(tasks, why, cause) },
  grantOf: kag.grantOf, ownFactsOnly: kag.ownFactsOnly, handedOnly: kag.handedOnly, ownFactSessions: ownFacts, allowOf: kag.allowOf, reviewHeld: kag.reviewHeld,
  onTool: (key, tool, refused) => (progress.tool(key, tool), runs.emit(key, refused ? 'refusal' : 'tool', refused ? `${tool}: ${refused}` : tool)),
}) : undefined
if (sdk) mkdirSync(MEM.own, { recursive: true })
kag.sync(Date.now())

const saved = store.sessions()
const runningAtStart = tmux.adoptable(OWNER_KEY_IS_NEW)
for (const [k, id] of Object.entries(saved)) if (!tmux.hasTranscript(id) && !runningAtStart.has(id)) { delete saved[k]; store.forget(k) }
const onPane = new Set(Object.keys(saved).filter(k => runningAtStart.has(saved[k]!)))
const runner = !sdk ? tmux.runner : onPane.size ? mixRunners(tmux.runner, sdk.runner, onPane) : sdk.runner
const d: Dispatcher<ToSession> = new Dispatcher<ToSession>(runner, {
  max: MAX, idleMs: IDLE_MIN * 60_000, connectMs: (CLAUDE.includes('development-channels') ? 30 : 3) * 60_000,
  evictMs: 2 * 60_000, newId: randomUUID, saved, stale: ownFacts.stale, onHeld: ownFacts.held, onSent: (key, m) => { if (m.type === 'task') slack.delivered(m); if (m.type === 'task') handoff.sent(key, m); if (sdk && !onPane.has(key) && m.type === 'task' && m.scheduled && m.job) sentToKagelet(store, key, m.job, m.replayed); const marks = m.type === 'task' && markDelivered((store.load('threadMarks') ?? {}) as Record<string, ThreadMark>, key, m, d.idOf(key)); if (marks) store.save('threadMarks', marks) }, onAccepted: (_key, m) => { const thread = m.type === 'task' ? answeredAsk(m, ledgers.text('waiting'), slack.ids.botDm) : undefined; if (thread) ledgers.add('waiting', ['answered', thread, '', '']) },
})
const noteOf = (why: Why, t: Task) => rerunNote(why, postedSince(ledgers.text('posted'), t, t.since ?? 0))
const scheduled = (id: string) => store.schedules().some(s => s.id === id), redeliver = (key: string, task: Task) => { const r = toSession(key, { ...task, replayed: true }); if (r === 'failed') failed(task); return r }
const gaveUp = (task: Task) => { ends.cut([task], 'restarted'); if (task.job && !task.once) void owner.say(ownerLines.turnUnfinished(task.meta.place, cutLine('restarted', false)!)) }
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
d.adopt(Object.keys(saved).filter(k => runningAtStart.has(saved[k]!)), Date.now())
restoreHolds(DIR, d)
const pingThread = threadPing({ title: Title, bot, user, thread: key => store.conversation(key)?.conversation, posted: cells => ledgers.add('posted', cells, 'notice:ping') })
const inOwnerDm = (key: string) => store.conversation(key)?.conversation.chat === slack.ids.botDm, schedules = scheduler({ store, failed, activeKagelet: kag.active, jobStateDir: `${DIR}/job-state`,
  soon: (fn, ms) => { setTimeout(() => { const now = Date.now(); if (!limits.draining(now)) fn(now) }, ms).unref() },
  deliver: kageletDeliver(kag.notes, toSession, kag.board),
  ready: key => d.ready(key),
  trusted: key => store.trust(key) === true, shared: () => config.sharedTools ?? [], job: { end: k => { if (!d.hasBackground(k)) d.reset(k) }, project: PROJECT, carryChars: () => config.harness?.jobCarryChars ?? 500, laneDefault: () => config.harness?.jobLaneDefault ?? true, freshEvery: () => config.harness?.jobFreshEvery ?? 20, carryCount: () => config.harness?.jobCarry ?? 5, posted: () => ledgers.text('posted'), catchUp: () => ({ hours: config.harness?.jobCatchUpHours ?? 12, staggerSeconds: config.harness?.jobCatchUpStaggerSeconds ?? 15 }) },
  ran: j => ledgers.add('runs', [j.id, j.key]), board: kag.jobGoals.board, held: jobBudget({ cap: () => config.jobs?.dailyUsd, costs: since => ledgers.text('costs', new Date(since).toISOString()), tell: t => void owner.say(t), store }).held,
  offline: () => !slackLink.up, tripwires: () => config.tripwires ?? {}, event: e => ledgers.event(e), owner: t => owner.say(t), pause: id => 'text' in jobHands({ action: 'pause', id }), waiting: (s, what) => askPausedJob(ledgers, s.key, what), repairs: s => calm.on() && inOwnerDm(s.key), ping: async (s, text) => inOwnerDm(s.key) && calm.quiet(text) || pingThread(s.key, text, s.id),
})
importCrons(DIR, runningAtStart.size, schedules, t => void owner.say(t))

const { github, meeting, email, voice, siri, sms, replies, replayOf, jobs, clock, taskOver, whereOf, waChat } = startConnectors({ asks, off: () => !!off, appChat: words => commands.start(words), posted: (cells, kind) => ledgers.add('posted', cells, kind), cardOpen: key => deferred.pending(key, Date.now()), secrets, conn, store, slack, bot, ping: pingThread, say: owner.say, ownerAnswer: waCardsOut.answer, ownerSpoke: at => profile.spoke(at), NAME, CODE, DIR, d, inbox, deliver, placeOf, failed, emails: TEAMMATE_EMAILS, schedules, event: ledgers.event, ledgers, tripwires: config.tripwires, shared: () => config.sharedTools ?? [] })
listenForCommands(slack.transport, { user, team: slack.ids.team!, commands: COMMANDS, ledgers })

function failed(m: ToSession) {
  if (m.type !== 'task') return
  limits.turn('', [m], undefined, Date.now()); taskOver(m, false)
  if (m.job) jobRan(store, m.job, false, Date.now())
  handoff.handed(m)
  log('could not deliver to a session:', m.meta.place, m.origin.ts, `(attach: tmux attach -t ${NAME})`)
  if (!m.origin.ts) void owner.say(startFailedNote(m.meta.place, d.lastStartError(), true))
  else if (!answersInThread(m)) void owner.say(startFailedNote(whereOf(m), d.lastStartError()))
  else slack.failed(m)
}

const jobHands = ownerJobs({ store, dir: DIR, jobs, tune: schedules.tune, unpaused: s => closePausedJob(ledgers, s.key, s.id) })
const digests = ownerDigests({ calm, pauseJob: id => 'text' in jobHands({ action: 'pause', id }), app: { zone: () => ownerZone(profile.get()), save: notes.add }, dir: DIR, ledgers, store, placeOf, costTracked: !!sdk, expireHours: () => config.waiting?.expireHours ?? 72, notify: t => owner.say(t), claudeLogin: () => readClaudeLogin({ dir: DIR, hasToken: !!secrets.claudeToken }) })
const dreaming = dreams({ dir: DIR, code: CODE, title: Title, botDm: slack.ids.botDm, mem: MEM, project: PROJECT, kagelets: kag.dir, kmem: kag.kmem, hasSdk: !!sdk, limits: () => ({ ...DREAM_LIMITS, ...config.dream }), trends: kag.trends, workResults: ghWorkResults(),
  store, ledgers, placeOf, paused: () => !!limits.paused(), quiet: now => d.quietEverywhere(now), off: now => offHours(profile.get(), now), deliver, toSession, startFresh: key => { if (d.ready(key) === 'ready') d.reset(key) } })
const updates = hubUpdates({ code: CODE, dir: DIR, ledgers, quiet: now => d.quietEverywhere(now) && !limits.paused(now), waitsFor: now => [...d.unquiet(now).map(u => `${logKey(u.key)} is ${u.why}`), ...limits.paused(now) ? ['the usage limit pause'] : []].join(', '), notify: t => owner.say(t) })
const VERSION = updates.VERSION

const doctor = selfCheck({ code: CODE, store, ledgers, say: t => owner.say(t), reporter, failureRepeats: config.report?.failureRepeats ?? 3 })
runJobs([
  { name: 'doctor', every: 3_600_000, run: doctor },
  { name: 'schedules', every: 20_000, run: now => { if (!limits.draining(now)) schedules.tick(now); jobs.swaps.tick(now) } },
  { name: 'sweep', every: 60_000, run: now => d.sweep(now).forEach(failed) },
  { name: 'quiet turns', every: 60_000, run: now => seeQuiet(sdk?.watched() ?? [], now, !!limits.paused(now)) },
  { name: 'limit pause', every: 20_000, run: now => { retries.tick(now); return limits.tick(now) } },
  { name: 'monitor health', every: 10 * 60_000, run: now => {
    const t = tripwireCfg(config.tripwires ?? {})
    if (!limits.paused(now)) monitorHealth(store, now, t.on ? t.failPing : 0, notes.add, key => !sdk || onPane.has(key) || d.ready(key) !== 'ready')
  } },
  { name: 'daily note', every: 10 * 60_000, run: digests.dailyNote },
  { name: 'self-update', every: 60_000, run: updates.selfUpdate },
  ...config.autoUpdate === false ? [] : [{ name: 'auto-update', every: 6 * 3_600_000, run: updates.autoUpdate }],
  { name: 'auto-release', every: 3_600_000, run: updates.autoRelease },
  { name: 'hub-log', every: 3_600_000, run: () => rotate(HUB.log) },
  { name: 'kagelets', every: 60_000, run: kag.sync },
  google.job,
  { name: 'lapsed yes', every: 60_000, run: now => deferred.lapsed(now).forEach(c => void owner.say(ownerLines.yesLapsed(quotedLine(approvalPreview(c.tool, c.input)).slice(0, 300) || c.tool, whereOf(c.task)))) },
  { name: 'app-keep', every: 30_000, run: () => appKeep.sweep() },
  { name: 'dream', every: 10 * 60_000, run: dreaming.dream },
  { name: 'kagelet dreams', every: 10 * 60_000, run: dreaming.kageletDreams },
  { name: 'progress', every: 60_000, run: progress.tick }, { name: 'retro', every: 10 * 60_000, run: digests.weeklyRetro }, ...clock, startForPhones(DIR, CODE, OWNER_KEY, owner.say), rebuildPage(DIR, CODE, OWNER_KEY), ...process.platform === 'darwin' ? [reloadApp(DIR, CODE, OWNER_KEY)] : [], lowDiskClock({ free: async () => (await computerFacts()).freeBytes, state: store, notify: owner.say }), ...needs.jobs,
  { name: 'kagelet messages', every: 20_000, run: now => { kag.routes.pump(now); kag.needs.pump(now); kag.measure(now) } },
  { name: 'events', every: 3_600_000, run: now => ledgers.pruneEvents(new Date(now - EVENT_DAYS * 86_400_000).toISOString()) }, ...startTelemetry({ config: config.telemetry, dir: DIR, code: CODE, ledgers, state: store, notify: t => owner.say(t), usage: sdk?.usage, shape: () => { const s = store.schedules(); return { email: +!!conn.email?.on, voice: +!!conn.voice?.on, whatsapp: +!!conn.whatsapp?.on, github: +!!conn.github, meeting: +!!conn.meeting, browser: +!!conn.browser, schedules: s.length, tripwires: s.filter(j => j.trigger).length, kagelets: [...kag.lanes()].length, teammates: TEAMMATES.length } } }),
], stalls)

let waSelf: string | undefined
const refreshWaSelf = () => { if (waOn) void wahaSelf(wahaUrl(config.connectors?.whatsapp?.wahaUrl), secrets.waha!.WAHA_API_KEY!).then(id => { waSelf = id ?? waSelf }) }
refreshWaSelf()
const inThread = (key: string, k: string) => k === key || k.startsWith(`${key}#`)
const liveKeys = () => { const s = d.status(Date.now()); return [...s.live.map(l => l.key), ...s.waiting, ...s.held] }
const threadMeta = threadMetaStore({
  store, ledgers, known: key => !!d.idOf(key), end: key => void stopThread(key, false), ownerChat: () => { refreshWaSelf(); return waSelf },
  live: key => liveKeys().some(k => inThread(key, k)),
  kageletsAt: key => [...kageletListRows(readKagelets(kageletsDir(DIR)), ledgers, Date.now()), ...kageletListRows(readKagelets(kageletsDir(DIR)), ledgers, Date.now(), true)].filter(r => r.key?.startsWith(`${key}#side-kagelet-`)).map(r => r.name),
  erase: key => { for (const k of Object.keys(d.saved()).filter(k => inThread(key, k))) d.reset(k); eraseThread({ store, project: PROJECT, files: `${DIR}/files` }, key) },
})
const closedTo = (key: string, t: Task) => { threadMeta.reopen(key); return closedOnly(key, t) }
const commands = ownerCommands({ zone: () => ownerZone(profile.get()), d, store, ledgers, limits, MAX, placeOf, closedTo, noteTrust, failed, dropRelay: key => { ssm.drop(key); keys.drop(key) }, botDm: slack.ids.botDm, post: slack.say, deliver, newId: randomUUID, mainPlace: `DM with ${Title}`, dir: DIR })
const watcher = configWatcher({
  envFile: ENV_FILE, boot: { config, secrets }, log, apply: l => { slack.allow(l); email?.allow(l.emails) }, tell: text => void owner.say(text),
  event: (kind, keys) => ledgers.event({ kind, who: 'config', trace: '', detail: keys.join(', ') }),
  restartWanted: yes => updates.restartWanted(yes),
})
const slackLogin = slackSignIn(off, () => updates.restartToConnect())
const facts = connectorFacts({ envFile: ENV_FILE, chrome: () => browser?.connected(), github: () => github?.installations(), voiceHeard: () => health.rows(Date.now()).some(r => r.name === 'voice' && 'lastHeardAt' in r && !!r.lastHeardAt), waha: waOn ? { url: wahaUrl(config.connectors?.whatsapp?.wahaUrl), key: secrets.waha!.WAHA_API_KEY! } : undefined })
const waitingSoon = lately(5_000, text => waitingRows(text, placeOf)), handledSoon = lately(5_000, text => handledRows(text, placeOf, Date.now()))
listenForSessions(HUB.sock, d, { ownerKey: OWNER_KEY, ...off && { note: keepNote }, connect: connectFlow({ envFile: ENV_FILE, github: liveGithubSetup({ envFile: ENV_FILE, code: CODE }), githubInstall: () => github?.installations() === 0 ? `https://github.com/apps/${conn.github?.app?.slug}/installations/new` : undefined, connected: (p, state) => { if (p === 'google') google.clearTrouble(); else { slackLogin.done(state); watcher.check() } }, troubled: p => p === 'google' ? !!google.trouble().google : p === 'slack' && !!slackLogin.trouble().slack }), thread: threadMeta.command, watched: appOpen.seen, ...replies, failed, health: () => health.lines(Date.now()), healthRows: () => health.rows(Date.now()), runner: runnerNow.now, schedules: jobs, tell: commands.tell, start: commands.start, say: commands.say, away: off ? () => Promise.reject(new Error(SLACK_OFF)) : slack.afk?.command, settings: appSettings({ envFile: ENV_FILE, profile, running: () => config, fresh: () => isNewInstall({ slackOff: !!off, slackTrouble: !!off?.trouble, channel: config.owner?.channel, sessions: sessionKeys().length }), runner: runnerNow.now, away: () => ({ on: !!slack.afk?.away(), until: slack.afk?.until() }) }), jobs: jobHands, ...appSavers({ envFile: ENV_FILE, reload: () => watcher.check(), checkSms: smsCheck, checkSlack: checkSlackToken }), relay: commands.relay, update: stable => fastForward(CODE, stable), trust: trust.command, inboxAct: waitingInbox.actOn, reload: watcher.check, paused: () => limits.paused(), limitCounts: () => limits.counts,
  threads: () => { const mask = masker({ ownerKey: OWNER_KEY, secrets }, sessionKeys()); return threadRows(savedThreadsIn(HUB.db), d.status(Date.now()), k => { const id = d.idOf(k); const topic = id ? topics(id) : undefined; if (topic) store.setTopic(k, topic); return topic }, threadMeta.table(), k => { const id = d.idOf(k); const raw = id ? previews(id) : undefined; return raw ? { ...raw, preview: mask(raw.preview) } : undefined }, k => { const id = d.idOf(k); return id ? faileds(id) : undefined }) },
  waiting: () => waitingSoon(ledgers.text('waiting')), handled: () => handledSoon(ledgers.text('waiting')), orders: hands.orders,
  jobRows: () => { const now = Date.now(); const running = new Set(d.status(now).live.filter(l => l.state !== 'quiet').map(l => l.key)); return { jobs: scheduleRowsIn(HUB.db, placeOf, now, running), kagelets: kageletListRows(readKagelets(kageletsDir(DIR)), ledgers, now, false, running), archivedKagelets: kageletListRows(readKagelets(kageletsDir(DIR)), ledgers, now, true, running) } },
  whatsappLink: waOn ? whatsappLink({ url: wahaUrl(config.connectors?.whatsapp?.wahaUrl), key: secrets.waha!.WAHA_API_KEY!, onWorking: () => void facts.refreshWhatsapp() }) : undefined,
  connectors: () => { const f = facts(); return withCan(connectorSetupRows(ENV_FILE, { config, secrets, trouble: slackLogin.atStart }, { ...google.trouble(), ...slackLogin.trouble() }, f), f) }, chat: chatReader({ project: PROJECT, shots: `${DIR}/files/shots`, files: `${DIR}/files`, idOf: k => d.idOf(k), keys: sessionKeys, ownerKey: OWNER_KEY, secrets }), search: messageSearch({ project: PROJECT, keys: () => savedThreadsIn(HUB.db).map(t => t.key).filter(k => !k.includes('#side-dream') && !k.includes('#side-kdream-')), idOf: k => d.idOf(k), ownerKey: OWNER_KEY, secrets }), permissions: hubPermissions({ store, kagelets: kag, relay: commands.relay, placeOf, config: () => config, cwd: process.cwd() }), cards: cardList({ open: () => [...deferred.open(Date.now()), ...live.open()], ownerKey: OWNER_KEY, secrets, placeOf }), notes: () => { appKeep.shown(); return noteList({ list: () => notes.list(Date.now()), keys: sessionKeys, ownerKey: OWNER_KEY, secrets })() }, kageletInfo: name => kageletInfo({ dir: kageletsDir(DIR), ledgers: { runs: ledgers.text('runs'), costs: ledgers.text('costs'), reports: ledgers.text('reports') }, mask: masker({ ownerKey: OWNER_KEY, secrets }, sessionKeys()), now: Date.now() })(name), spend: () => spendNow(ledgers.text('costs'), Date.now()), people: () => slack.nameMap?.() ?? {}, verdict: ownerVerdict,
  end: (key, cut) => stopThread(key, cut), kagelet: (action, name) => action === 'unhold' ? Promise.resolve(ownerLines.holdsLifted(name, deferred.unhold(name, Date.now()))) : action === 'run' || action === 'archive' || action === 'restore' ? Promise.resolve(kag.manager.act(action, name, Date.now())) : kag.manager.manage({ action, name }, Date.now()),
  quiesce: () => { const now = Date.now(); limits.drain(now); return d.unquiet(now).filter(u => u.why !== 'just active' && u.why !== 'open in a terminal') }, callCode: voice?.issueCode })

await slack.start()
try { for (const f of sweepKeptCopies(ENV_FILE)) log(`deleted ${f}, 7 days after it was kept`) } catch (e) { log(`could not sweep old settings files: ${e}`) }
startupNotes({ dir: DIR, code: CODE, version: VERSION, envFile: ENV_FILE, store, say: owner.say, tokens: off ? {} : { user: secrets.slack?.user, bot: secrets.slack?.bot } })
store.prune(Date.now() - INBOX_KEPT_MS)
kag.routes.replay(Date.now()); kag.needs.replay(Date.now())
recover({ started: STARTED, store, turns, limits, retries, ends, lost, replayOf, send: toSession, now: Date.now(), known: key => !!d.resumable(key) && tmux.hasTranscript(d.idOf(key)!), note: (_, t, since) => listed(postedSince(ledgers.text('posted'), t, since)) })
log(off ? `listening as ${slack.botUser} (@${NAME}) in the app, with no Slack; up to ${MAX} sessions` : `listening as ${slack.botUser} (@${NAME}) over ${slackHttp ? 'HTTP' : 'Socket Mode'} for ${slack.ownerName} ${slack.ids.owner}; up to ${MAX} sessions; teammates ${TEAMMATES.join(',') || 'none'}`)
