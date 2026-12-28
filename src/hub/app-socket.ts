import type { stopLine } from '../core/board.ts'
import type { Config } from '../core/config.ts'
import type { connectorHealth } from '../core/connector-health.ts'
import { ownerLines } from '../core/messages.ts'
import type { runnerRecord } from '../core/runner-health.ts'
import type { Dispatcher } from '../core/sessions.ts'
import { SLACK_OFF } from '../core/slack-setup.ts'
import { smsCheck } from '../connectors/sms-send.ts'
import { wahaUrl } from '../connectors/whatsapp.ts'
import type { appPresence } from '../runtime/app-presence.ts'
import { configWatcher } from '../runtime/config-watch.ts'
import type { limitPause } from '../runtime/limit-pause.ts'
import { log } from '../runtime/log.ts'
import type { ToSession } from '../runtime/protocol.ts'
import { fastForward } from '../runtime/self-update.ts'
import { listenForSessions } from '../runtime/session-link.ts'
import { checkSlackToken } from '../runtime/slack-scopes.ts'
import type { Store } from '../runtime/store.ts'
import { eraseThread, threadMeta as threadMetaStore } from '../runtime/thread-meta.ts'
import { chatHands, detailHands, kageletShelves, rowHands, type Shelves } from './app-reads.ts'
import { appSettings, isNewInstall } from './app-settings.ts'
import type { startBrowser } from './browser-start.ts'
import { connectorSetupRows } from './config.ts'
import { liveGithubSetup } from './connect-github.ts'
import { connectFlow } from './connect-oauth.ts'
import { withCan } from './connector-can.ts'
import { connectorFacts } from './connector-facts.ts'
import type { startConnectors } from './connectors.ts'
import type { startGoogle } from './google-start.ts'
import type { ownerInbox } from './inbox.ts'
import { appSavers } from './option-save.ts'
import type { ownerJobs } from './owner-jobs.ts'
import type { ownerLine, ownerProfile } from './owner-profile.ts'
import { slackSignIn, type slackSide } from './slack-side.ts'
import type { trustFor } from './trust.ts'
import type { hubUpdates } from './updates.ts'
import { whatsappLink } from './whatsapp-link.ts'

type Connectors = ReturnType<typeof startConnectors>
type SlackSide = Awaited<ReturnType<typeof slackSide>>
type ThreadParts = Shelves & {
  PROJECT: string
  store: Store
  d: Dispatcher<ToSession>
  stopThread: (key: string, cut: boolean) => ReturnType<typeof stopLine>
  ownerChat: () => string | undefined
}

export function hubThreadMeta(parts: ThreadParts) {
  const { DIR, PROJECT, store, ledgers, d, stopThread, ownerChat } = parts
  const inThread = (key: string, k: string) => k === key || k.startsWith(`${key}#`)
  const liveKeys = () => {
    const s = d.status(Date.now())
    return [...s.live.map(l => l.key), ...s.waiting, ...s.held]
  }
  return threadMetaStore({
    store,
    ledgers,
    known: key => !!d.idOf(key),
    end: key => void stopThread(key, false),
    ownerChat,
    live: key => liveKeys().some(k => inThread(key, k)),
    kageletsAt: key =>
      Object.values(kageletShelves(parts, Date.now()))
        .flat()
        .filter(r => r.key?.startsWith(`${key}#side-kagelet-`))
        .map(r => r.name),
    erase: key => {
      for (const k of Object.keys(d.saved()).filter(k => inThread(key, k))) d.reset(k)
      eraseThread({ store, project: PROJECT, files: `${DIR}/files` }, key)
    },
  })
}

type Parts = Parameters<typeof rowHands>[0] &
  Pick<SlackSide, 'off'> &
  Pick<Connectors, 'github' | 'voice' | 'email' | 'jobs' | 'replies'> & {
    CODE: string
    ENV_FILE: string
    conn: NonNullable<Config['connectors']>
    waOn: boolean
    health: ReturnType<typeof connectorHealth>
    keepNote: (text: string) => void
    owner: ReturnType<typeof ownerLine>
    appOpen: ReturnType<typeof appPresence>
    waitingInbox: ReturnType<typeof ownerInbox>
    stopThread: ThreadParts['stopThread']
    failed: (m: ToSession) => void
    ownerVerdict: (id: string, behavior: 'allow' | 'deny', always?: true, onComputer?: true) => boolean
    google: ReturnType<typeof startGoogle>
    profile: ReturnType<typeof ownerProfile>
    browser: ReturnType<typeof startBrowser>['browser']
    jobHands: ReturnType<typeof ownerJobs>
    limits: ReturnType<typeof limitPause>
    runnerNow: ReturnType<typeof runnerRecord>
    trust: ReturnType<typeof trustFor>
    updates: ReturnType<typeof hubUpdates>
  }

type Wired = Parts & { watcher: ReturnType<typeof configWatcher>; slackLogin: ReturnType<typeof slackSignIn> }

function watchSettings({ ENV_FILE, config, secrets, slack, email, owner, ledgers, updates }: Parts) {
  return configWatcher({
    envFile: ENV_FILE,
    boot: { config, secrets },
    log,
    apply: l => {
      slack.allow(l)
      email?.allow(l.emails)
    },
    tell: text => void owner.say(text),
    event: (kind, keys) => ledgers.event({ kind, who: 'config', trace: '', detail: keys.join(', ') }),
    restartWanted: yes => updates.restartWanted(yes),
  })
}

function accountHands({ ENV_FILE, CODE, conn, github, google, slackLogin, watcher }: Wired) {
  return {
    connect: connectFlow({
      envFile: ENV_FILE,
      github: liveGithubSetup({ envFile: ENV_FILE, code: CODE }),
      githubInstall: () => (github?.installations() === 0 ? `https://github.com/apps/${conn.github?.app?.slug}/installations/new` : undefined),
      connected: (p, state) => {
        if (p === 'google') google.clearTrouble()
        else {
          slackLogin.done(state)
          watcher.check()
        }
      },
      troubled: p => (p === 'google' ? !!google.trouble().google : p === 'slack' && !!slackLogin.trouble().slack),
    }),
    ...appSavers({ envFile: ENV_FILE, reload: () => watcher.check(), checkSms: smsCheck, checkSlack: checkSlackToken }),
    reload: watcher.check,
  }
}

function settingsHands({ ENV_FILE, config, off, slack, profile, runnerNow, sessionKeys }: Parts) {
  return appSettings({
    envFile: ENV_FILE,
    profile,
    running: () => config,
    fresh: () => isNewInstall({ slackOff: !!off, slackTrouble: !!off?.trouble, channel: config.owner?.channel, sessions: sessionKeys().length }),
    runner: runnerNow.now,
    away: () => ({ on: !!slack.afk?.away(), until: slack.afk?.until() }),
  })
}

function connectorHands(parts: Wired) {
  const { ENV_FILE, config, secrets, waOn, browser, github, health, google, slackLogin } = parts
  const facts = connectorFacts({
    envFile: ENV_FILE,
    chrome: () => browser?.connected(),
    github: () => github?.installations(),
    voiceHeard: () => health.rows(Date.now()).some(r => r.name === 'voice' && 'lastHeardAt' in r && !!r.lastHeardAt),
    waha: waOn ? { url: wahaUrl(config.connectors?.whatsapp?.wahaUrl), key: secrets.waha!.WAHA_API_KEY! } : undefined,
  })
  return {
    whatsappLink: waOn
      ? whatsappLink({ url: wahaUrl(config.connectors?.whatsapp?.wahaUrl), key: secrets.waha!.WAHA_API_KEY!, onWorking: () => void facts.refreshWhatsapp() })
      : undefined,
    connectors: () => {
      const f = facts()
      return withCan(connectorSetupRows(ENV_FILE, { config, secrets, trouble: slackLogin.atStart }, { ...google.trouble(), ...slackLogin.trouble() }, f), f)
    },
  }
}

function actionHands({
  CODE,
  off,
  slack,
  commands,
  threadMeta,
  appOpen,
  jobHands,
  trust,
  waitingInbox,
  ownerVerdict,
  stopThread,
  kag,
  deferred,
  limits,
  d,
  voice,
}: Parts) {
  return {
    thread: threadMeta.command,
    watched: appOpen.seen,
    tell: commands.tell,
    start: commands.start,
    say: commands.say,
    away: off ? () => Promise.reject(new Error(SLACK_OFF)) : slack.afk?.command,
    jobs: jobHands,
    relay: commands.relay,
    update: (stable: boolean) => fastForward(CODE, stable),
    trust: trust.command,
    inboxAct: waitingInbox.actOn,
    verdict: ownerVerdict,
    end: (key: string, cut: boolean) => stopThread(key, cut),
    kagelet: (action, name) =>
      action === 'unhold'
        ? Promise.resolve(ownerLines.holdsLifted(name, deferred.unhold(name, Date.now())))
        : action === 'run' || action === 'archive' || action === 'restore'
          ? Promise.resolve(kag.manager.act(action, name, Date.now()))
          : kag.manager.manage({ action, name }, Date.now()),
    quiesce: () => {
      const now = Date.now()
      limits.drain(now)
      return d.unquiet(now).filter(u => u.why !== 'just active' && u.why !== 'open in a terminal')
    },
    callCode: voice?.issueCode,
  } satisfies Partial<Parameters<typeof listenForSessions>[2]>
}

export function openAppSocket(parts: Parts) {
  const { HUB, OWNER_KEY, off, keepNote, replies, failed, health, runnerNow, jobs, limits, d, updates } = parts
  const wired: Wired = { ...parts, watcher: watchSettings(parts), slackLogin: slackSignIn(off, () => updates.restartToConnect()) }
  listenForSessions(HUB.sock, d, {
    ownerKey: OWNER_KEY,
    ...(off && { note: keepNote }),
    ...replies,
    failed,
    health: () => health.lines(Date.now()),
    healthRows: () => health.rows(Date.now()),
    runner: runnerNow.now,
    schedules: jobs,
    settings: settingsHands(parts),
    paused: () => limits.paused(),
    limitCounts: () => limits.counts,
    ...accountHands(wired),
    ...rowHands(parts),
    ...connectorHands(wired),
    ...chatHands(parts),
    ...detailHands(parts),
    ...actionHands(parts),
  })
}
