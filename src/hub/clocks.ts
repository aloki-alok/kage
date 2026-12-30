import type { Config } from '../core/config.ts'
import { EVENT_DAYS } from '../core/events.ts'
import { ownerLines } from '../core/messages.ts'
import { approvalPreview } from '../core/preview.ts'
import type { quietTurns } from '../core/quiet-turns.ts'
import type { Dispatcher } from '../core/sessions.ts'
import { quotedLine } from '../core/text.ts'
import { computerFacts } from '../runtime/computer-facts.ts'
import type { hubFiles } from '../runtime/config-files.ts'
import type { deferredApprovals } from '../runtime/deferred-approvals.ts'
import { rotate } from '../runtime/hub-log.ts'
import type { Job } from '../runtime/jobs.ts'
import type { hubKagelets } from './kagelets.ts'
import type { openLedgers } from '../runtime/ledger.ts'
import type { limitPause } from '../runtime/limit-pause.ts'
import type { lostRuns } from '../runtime/lost-runs.ts'
import { lowDiskClock } from '../runtime/low-disk-clock.ts'
import { monitorHealth } from '../runtime/monitor-health.ts'
import type { needsWatch } from '../runtime/job-needs.ts'
import type { ownerNotes } from '../runtime/owner-notes.ts'
import { tripwireCfg } from '../runtime/probe-jobs.ts'
import type { ToSession } from '../runtime/protocol.ts'
import type { scheduler } from '../runtime/scheduler.ts'
import type { sdkSessions } from '../runtime/sdk-sessions.ts'
import type { Store } from '../runtime/store.ts'
import type { appKept } from './app-keep.ts'
import { rebuildPage, reloadApp } from './app-reload.ts'
import type { startConnectors } from './connectors.ts'
import type { dreams } from './dreams.ts'
import type { startGoogle } from './google-start.ts'
import type { ownerDigests } from './owner-digests.ts'
import type { ownerLine } from './owner-profile.ts'
import { startForPhones } from './phones-up.ts'
import type { progressLines } from './progress.ts'
import { startTelemetry } from './telemetry.ts'
import type { hubUpdates } from './updates.ts'

type Connectors = ReturnType<typeof startConnectors>

type Parts = {
  HUB: ReturnType<typeof hubFiles>
  DIR: string
  CODE: string
  OWNER_KEY: string
  TEAMMATES: string[]
  config: Config
  conn: NonNullable<Config['connectors']>
  store: Store
  ledgers: ReturnType<typeof openLedgers>
  notes: ReturnType<typeof ownerNotes>
  deferred: ReturnType<typeof deferredApprovals>
  owner: ReturnType<typeof ownerLine>
  appKeep: ReturnType<typeof appKept>
  google: ReturnType<typeof startGoogle>
  kag: ReturnType<typeof hubKagelets>
  needs: ReturnType<typeof needsWatch>
  d: Dispatcher<ToSession>
  hide: (s: string) => string
  onPane: Set<string>
  sdk: ReturnType<typeof sdkSessions> | undefined
  progress: ReturnType<typeof progressLines>
  seeQuiet: ReturnType<typeof quietTurns>
  limits: ReturnType<typeof limitPause>
  retries: ReturnType<typeof lostRuns>
  schedules: ReturnType<typeof scheduler>
  jobs: Connectors['jobs']
  clock: Connectors['clock']
  whereOf: Connectors['whereOf']
  failed: (m: ToSession) => void
  digests: ReturnType<typeof ownerDigests>
  dreaming: ReturnType<typeof dreams>
  updates: ReturnType<typeof hubUpdates>
  doctor: Job['run']
}

function monitorClock({ config, limits, store, notes, sdk, onPane, d }: Parts): Job {
  return {
    name: 'monitor health',
    every: 10 * 60_000,
    run: now => {
      const t = tripwireCfg(config.tripwires ?? {})
      if (!limits.paused(now)) monitorHealth(store, now, t.on ? t.failPing : 0, notes.add, key => !sdk || onPane.has(key) || d.ready(key) !== 'ready')
    },
  }
}

function telemetryClocks({ config, DIR, CODE, ledgers, store, owner, sdk, conn, kag, TEAMMATES }: Parts): Job[] {
  const shape = () => {
    const s = store.schedules()
    return {
      email: +!!conn.email?.on,
      voice: +!!conn.voice?.on,
      whatsapp: +!!conn.whatsapp?.on,
      github: +!!conn.github,
      meeting: +!!conn.meeting,
      browser: +!!conn.browser,
      schedules: s.length,
      tripwires: s.filter(j => j.trigger).length,
      kagelets: [...kag.lanes()].length,
      teammates: TEAMMATES.length,
    }
  }
  return startTelemetry({ config: config.telemetry, dir: DIR, code: CODE, ledgers, state: store, notify: t => owner.say(t), usage: sdk?.usage, shape })
}

type Lapsing = Pick<Parts, 'deferred' | 'owner' | 'whereOf' | 'hide'>

export function lapsedYes({ deferred, owner, whereOf, hide }: Lapsing): Job {
  return {
    name: 'lapsed yes',
    every: 60_000,
    run: now =>
      deferred
        .lapsed(now)
        .forEach(c => void owner.say(ownerLines.yesLapsed(quotedLine(hide(approvalPreview(c.tool, c.input))).slice(0, 300) || c.tool, hide(whereOf(c.task))))),
  }
}

function updateClocks({ config, updates }: Parts): Job[] {
  return [
    { name: 'self-update', every: 60_000, run: updates.selfUpdate },
    ...(config.autoUpdate === false ? [] : [{ name: 'auto-update', every: 6 * 3_600_000, run: updates.autoUpdate }]),
    { name: 'auto-release', every: 3_600_000, run: updates.autoRelease },
  ]
}

function appClocks({ DIR, CODE, OWNER_KEY, owner }: Parts): Job[] {
  return [
    startForPhones(DIR, CODE, OWNER_KEY, owner.say),
    rebuildPage(DIR, CODE, OWNER_KEY),
    ...(process.platform === 'darwin' ? [reloadApp(DIR, CODE, OWNER_KEY)] : []),
  ]
}

export function hubClocks(parts: Parts): Job[] {
  const { HUB, store, ledgers, owner, appKeep, google, kag, needs, d, sdk, progress } = parts
  const { seeQuiet, limits, retries, schedules, jobs, clock, failed, digests, dreaming, doctor } = parts
  return [
    { name: 'doctor', every: 3_600_000, settled: true, run: doctor },
    {
      name: 'schedules',
      every: 20_000,
      run: now => {
        if (!limits.draining(now)) schedules.tick(now)
        jobs.swaps.tick(now)
      },
    },
    { name: 'sweep', every: 60_000, run: now => d.sweep(now).forEach(failed) },
    { name: 'quiet turns', every: 60_000, run: now => seeQuiet(sdk?.watched() ?? [], now, !!limits.paused(now)) },
    {
      name: 'limit pause',
      every: 20_000,
      run: now => {
        retries.tick(now)
        return limits.tick(now)
      },
    },
    monitorClock(parts),
    { name: 'daily note', every: 10 * 60_000, settled: true, run: digests.dailyNote },
    ...updateClocks(parts),
    { name: 'hub-log', every: 3_600_000, run: () => rotate(HUB.log) },
    { name: 'kagelets', every: 60_000, run: kag.sync },
    google.job,
    lapsedYes(parts),
    { name: 'app-keep', every: 30_000, run: () => appKeep.sweep() },
    { name: 'dream', every: 10 * 60_000, run: dreaming.dream },
    { name: 'kagelet dreams', every: 10 * 60_000, run: dreaming.kageletDreams },
    { name: 'progress', every: 60_000, run: progress.tick },
    { name: 'retro', every: 10 * 60_000, run: digests.weeklyRetro },
    ...clock,
    ...appClocks(parts),
    lowDiskClock({ free: async () => (await computerFacts()).freeBytes, state: store, notify: owner.say }),
    ...needs.jobs,
    {
      name: 'kagelet messages',
      every: 20_000,
      run: now => {
        kag.routes.pump(now)
        kag.needs.pump(now)
        kag.measure(now)
      },
    },
    { name: 'events', every: 3_600_000, run: now => ledgers.pruneEvents(new Date(now - EVENT_DAYS * 86_400_000).toISOString()) },
    ...telemetryClocks(parts),
  ]
}
