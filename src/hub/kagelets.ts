import type { Delivery } from '../core/sessions.ts'
import type { Task } from '../core/task.ts'
import { askable } from '../core/kagelets/people.ts'
import { addAllow, removeAllow, removeListed, budgetLeft, COST_FLAG, costFlags, kageletRows, onlyHanded, parseKagelet, type Kagelet, type KageletRow } from '../core/kagelets/kagelet.ts'
import { heldCommand } from '../core/held.ts'
import { chainCap, dailyCap, totalCap } from '../core/kagelets/view.ts'
import type { Config } from '../core/config.ts'
import { log } from '../runtime/log.ts'
import { costCap } from '../runtime/kagelets/cost-cap.ts'
import { noteGrant } from '../runtime/permissions.ts'
import { DB_READ, kageletTier } from '../core/access.ts'
import { kageletsDir, pauseKagelet, readKagelets, writeJob } from '../runtime/kagelets/files.ts'
import { kageletIncidents } from '../runtime/kagelets/incidents.ts'
import { tailLines } from '../runtime/transcript-tail.ts'
import { transcriptSteps } from '../core/transcript.ts'
import { kageletManager } from '../runtime/kagelets/manager.ts'
import { kageletMemory } from '../runtime/kagelets/memory.ts'
import { kageletDeliver, NOTE_CAP, ownerNotes } from '../runtime/kagelets/notes.ts'
import { kageletMeasures } from '../runtime/kagelets/measures.ts'
import { kageletNeeds } from '../runtime/kagelets/needs.ts'
import { kageletRoutes } from '../runtime/kagelets/routes.ts'
import { kageletReview } from '../runtime/kagelets/review.ts'
import { kageletHandovers, type AskedFrom, type Report } from '../runtime/kagelets/handovers.ts'
import { claudeOnce, emptyRoom } from '../runtime/claude-once.ts'
import { checkDraft } from '../core/kagelets/draft-check.ts'
import { cardVerdicts, reviewEvidence } from '../core/held-review.ts'
import { syncKagelets } from '../runtime/kagelets/sync.ts'
import type { Ledgers, runEvents } from '../runtime/ledger.ts'
import type { Store } from '../runtime/store.ts'
import type { Schedule } from '../core/cron.ts'

type Options = {
  dir: string; kl: NonNullable<Config['kagelets']>; mem: { own: string; owner: string }
  store: Store; ledgers: Ledgers; runs: ReturnType<typeof runEvents>; title: string; notify: (text: string, noted?: boolean) => Promise<boolean>
  hasSdk: () => boolean
  runNow: (id: string, now: number, lead?: string) => string | undefined
  lanes: { busy: (key: string) => boolean; last: (key: string) => number; cut: (key: string) => void }
  toSession: (key: string, task: Task) => Delivery; startError: () => string | undefined
  idle: (key: string) => boolean; paused: (now: number) => number | undefined
  openHome?: (owners: string[], name: string) => Promise<string>
  tripwires: () => Config['tripwires']
  readRoutes?: () => Record<string, string>
  ask?: (a: { model: string; system: string; prompt: string }) => Promise<string>
  hide: (s: string) => string
}
const LAST_WORDS_BYTES = 4_000_000

type Granted = { grants: Map<string, string[]>; models: Map<string, string>; allows: Map<string, string[]>; refused: boolean }
type Caps = { each: ReturnType<typeof dailyCap>; total: ReturnType<typeof totalCap>; chain: ReturnType<typeof chainCap> }
type Hub = { o: Options; dir: string; max: number; caps: Caps; g: Granted; kmem: ReturnType<typeof kageletMemory>; incidents: ReturnType<typeof kageletIncidents>; onStop: (key: string) => void }

const parsedIn = (dir: string) => readKagelets(dir).map(f => parseKagelet(f.name, f.text)).filter((k): k is Kagelet => !('error' in k))
const rowsIn = (dir: string, costs: string, now: number) => kageletRows(readKagelets(dir), { runs: '', costs, now })

function incidentsOf(o: Options, dir: string, g: Granted, onStop: (key: string) => void) {
  const { kl, store, ledgers } = o
  return kageletIncidents({
    store, perHour: () => kl.incidentsPerHour || 5, stallMs: () => (kl.turnStallMinutes || 20) * 60_000,
    retryable: name => !!rowsIn(dir, '', 0).find(r => r.name === name)?.cron,
    retry: (name, lead, now) => { const why = o.runNow(`kagelet-${name}`, now, lead); log(`kagelet ${name} retries${why ? `: ${why}` : ''}`) },
    pause: (name, now) => log(pauseKagelet(dir, name, true, now)),
    say: o.notify,
    last: (key, transcript) => {
      const { hide } = o
      const lines = transcript ? tailLines(transcript, LAST_WORDS_BYTES) : []
      return {
        words: lines.flatMap(line => transcriptSteps(line, hide)).filter(s => s.kind === 'says' || s.kind === 'error').at(-1)?.text ?? '',
        report: hide(ledgers.text('reports').split('\n').map(l => l.split('\t')).filter(r => r[1] === key.split('#side-kagelet-')[1]).at(-1)?.[2] ?? ''),
      }
    },
    live: () => [...g.grants.keys()].map(key => ({ key, busy: o.lanes.busy(key), last: o.lanes.last(key), trace: o.runs.of(key)?.trace })),
    cut: key => { onStop(key); o.lanes.cut(key) },
  })
}

function capPaused(o: Options, rows: KageletRow[], name: string, why: string) {
  const r = rows.find(x => x.name === name)!
  o.ledgers.add('reports', [name, why, 'the owner to resume it, or a higher cap'])
  o.runs.emit(r.key!, 'cap-pause', why)
  o.ledgers.add('waiting', ['open', r.key!.split('#')[0]!, r.link ?? '', `kagelet ${name} ${why}`])
  log(`kagelet ${name} ${why}`)
}

function sync(h: Hub, now: number) {
  const { o, dir, g } = h, { store, ledgers } = o
  h.incidents.stalls(now)
  let files = readKagelets(dir)
  if (!o.hasSdk() && files.length) { if (!g.refused) log('kagelets need the Agent SDK runner (harness.runtime is not tmux), so none runs'); g.refused = true; files = [] }
  const ran = ledgers.text('runs'), costs = ledgers.text('costs')
  const rows = kageletRows(files, { runs: ran, costs, now })
  for (const f of costFlags(rows, { runs: ran, costs, reports: ledgers.text('reports') }, now)) { ledgers.add('reports', [`${COST_FLAG}${f.name}`, f.line, '']); log(`kagelet cost flag: ${f.line}`) }
  if (costCap({ dir, store, title: o.title, tell: o.notify, flag: (name, why) => capPaused(o, rows, name, why) }, rows, h.caps, now).length) files = readKagelets(dir)
  g.grants = syncKagelets(files, store, now, log, h.max, name => h.kmem.notes(name), o.notify)
  g.models = new Map(rows.filter(r => r.key && r.model && g.grants.has(r.key)).map(r => [r.key!, r.model!]))
  g.allows = new Map(files.map(f => parseKagelet(f.name, f.text)).flatMap(k => 'allow' in k && k.allow && g.grants.has(k.key) ? [[k.key, k.allow] as const] : []))
}

const cheapModel = (o: Options) => o.kl.reviewModel || 'haiku'
const askOnce = (o: Options) => o.ask ?? (async (a: { model: string; system: string; prompt: string }) => claudeOnce({ ...a, cwd: emptyRoom(o.dir), tools: '', timeoutMs: 30_000 }))

function reviewOf(o: Options, dir: string) {
  const { kl, ledgers } = o
  return kageletReview({
    settings: () => ({ release: kl.release ?? 'rules', perDay: kl.reviewsPerDay || 10, model: cheapModel(o) }),
    kagelet: key => parsedIn(dir).find(k => k.key === key),
    ask: askOnce(o),
    event: (key, detail) => o.runs.emit(key, 'held', detail),
    today: () => new Date().toISOString().slice(0, 10),
    evidence: kind => {
      const bar = { minVerdicts: kl.reviewMinVerdicts || 20, minAgreement: kl.reviewMinAgreement ?? 0.95, evidenceDays: kl.reviewEvidenceDays || 30 }
      return reviewEvidence(cardVerdicts(ledgers.text('card-verdicts')), kind, Date.now(), bar)
    },
  })
}

function rewrite(o: Options, dir: string, name: string, change: (text: string) => string, said: string): boolean {
  const f = readKagelets(dir).find(x => x.name === name), next = f && change(f.text)
  if (!f || next === f.text) return false
  writeJob(dir, name, next!)
  o.runs.emit(parsedIn(dir).find(k => k.name === name)?.key ?? name, 'held', said)
  return true
}

const grantsIn = (dir: string) => ({
  allowed: () => parsedIn(dir).flatMap(k => (k.allow ?? []).map(command => ({ name: k.name, command }))),
  held: () => parsedIn(dir).map(k => ({ name: k.name, tools: k.tools.filter(t => t === DB_READ || kageletTier(t) === 'write') })),
  asks: () => parsedIn(dir).flatMap(k => (['people', 'owners'] as const).flatMap(list => (k[list] ?? []).map(id => ({ name: k.name, list, id })))),
})

function alwaysAllow(o: Options, dir: string, key: string, tool: string, input: Record<string, unknown>) {
  const k = tool === 'Bash' ? parsedIn(dir).find(x => x.key === key) : undefined, f = k && readKagelets(dir).find(x => x.name === k.name)
  const command = String(input.command ?? ''), next = f && addAllow(f.text, command)
  if (!k || !next || next === f!.text) return
  writeJob(dir, k.name, next)
  noteGrant(o.store, `kagelet:${k.name}:${command}`, Date.now())
  o.runs.emit(key, 'held', `always allowed by the owner: ${heldCommand(command)}`)
}

type Talk = { h: Hub; notes: ReturnType<typeof ownerNotes>; manager: ReturnType<typeof kageletManager>; handovers: ReturnType<typeof kageletHandovers>; needs: ReturnType<typeof kageletNeeds> }

function handsOver(r: KageletRow, runNow: boolean, asked: boolean, owed: boolean) {
  if (!r.cron && !r.after) return true
  if (!asked && owed && runNow) return r.state !== 'paused'
  if (!runNow || !asked || (!r.cron && !r.takes)) return false
  return r.state !== 'paused' || !r.cron
}

async function tell(t: Talk, name: string, text: string, runNow: boolean, now: number, from?: AskedFrom, needId?: string): Promise<string> {
  const row = rowsIn(t.h.dir, '', now).find(r => r.name === name), lane = row?.key
  if (!lane || !t.h.g.grants.has(lane)) return `no kagelet named "${name}" runs here`
  const need = needId ? t.needs.textOf(needId) : undefined
  if (handsOver(row, runNow, !!from, !!need && t.handovers.owes(name, need, now))) {
    t.h.o.runs.emit(lane, 'owner-note', `${text.length} characters, handed over by Kage`)
    return t.handovers.hand(name, text, from, now, need)
  }
  t.notes.tell(lane, text)
  t.h.o.runs.emit(lane, 'owner-note', `${text.length} characters, from Kage`)
  return runNow ? `told ${name}. ${await t.manager.manage({ action: 'run', name }, now)}` : `told ${name}: its next run reads it`
}

function ask(t: Talk, chat: string, thread: string, name: string, from: string, text: string, now: number): string {
  const { o } = t.h
  const [k] = askable(parsedIn(t.h.dir), chat, thread, name, from)
  if (!k) return ''
  if (onlyHanded(k)) return `${name} only takes work from Kage, so it cannot answer here.`
  t.notes.asked(k.key, from, text)
  o.runs.emit(k.key, 'people-ask', `${text.length} characters`)
  if (!k.cron) return `Noted for ${name}. It runs after ${k.after}, and reads this then.`
  if (!t.notes.mayRun(k.key, o.idle(k.key), now, o.kl.askRunsPerHour ?? 4)) return `Noted for ${name}. It reads this on its next run.`
  t.manager.manage({ action: 'run', name }, now).catch(e => log('kagelet ask run failed', e))
  return `Asked ${name}. It answers here.`
}

function hubOf(o: Options): Hub {
  const { kl, ledgers } = o
  const dir = kageletsDir(o.dir), g: Granted = { grants: new Map(), models: new Map(), allows: new Map(), refused: false }
  const kmem = kageletMemory({ dir, forbid: () => [o.mem.own, o.mem.owner], event: e => ledgers.event(e), waiting: cells => ledgers.add('waiting', cells) })
  const h: Hub = { o, dir, g, kmem, max: kl.max || 10, caps: { each: dailyCap(kl), total: totalCap(kl), chain: chainCap(kl) }, onStop: () => {}, incidents: incidentsOf(o, dir, g, key => h.onStop(key)) }
  return h
}

const withHandovers = (routes: ReturnType<typeof kageletRoutes>, handovers: ReturnType<typeof kageletHandovers>) => ({
  message: routes.message,
  pump: (now: number) => { routes.pump(now); handovers.pump(now) },
  settle: (tasks: Task[], done: boolean) => { routes.settle(tasks, done); handovers.settle(tasks, done) },
  replay: (now: number) => { routes.replay(now); handovers.replay(now) },
  reported: (key: string, out: Report) => { routes.reported(key, out); handovers.reported(key, out) },
  ended: (key: string, usd: number, transcript: string, now?: number, limited = false, error?: string) => { handovers.ended(key, limited, error); routes.ended(key, usd, transcript, now, limited, error) },
})

function jobMeasures(o: Options) {
  const { kl, store, ledgers } = o
  const m = kageletMeasures({ kind: 'job', store, tripwires: () => o.tripwires() ?? {}, settings: () => ({ measureMinutes: kl.measureMinutes || 60, trendRuns: kl.trendRuns || 5 }),
    event: (who, detail) => ledgers.event({ kind: 'objective', who: `job ${who}`, trace: '', chain: '', detail }) })
  return {
    approvals: m.approvals, approve: m.approve, forget: m.forget, lastMoved: m.lastMoved,
    board: (s: Schedule) => s.objective && m.board(s.id, s.objective),
    tick(now: number) {
      const jobs = store.schedules(), kept = new Set([...jobs.map(s => s.id), ...['paused-jobs', 'swapped-out'].flatMap(name => Object.keys((store.load(name) ?? {}) as object))])
      for (const id of m.known()) if (!kept.has(id)) m.forget(id)
      return m.tick(jobs.flatMap(s => s.objective ? [{ name: s.id, by: 'kage' as const, paused: false, objective: s.objective }] : []), now).catch(e => log('job measure failed', e))
    },
  }
}

const laneRules = (parsed: () => Kagelet[]) => {
  const every = (key: string, is: (k: Kagelet) => boolean) => key.includes('#side-kagelet-') && !parsed().some(k => k.key === key && !is(k))
  return {
    ownFactsOnly: (key: string) => every(key, k => !!k.takes),
    handedOnly: (key: string) => every(key, onlyHanded),
  }
}

export function hubKagelets(o: Options) {
  const { kl, store, ledgers } = o
  const h = hubOf(o), { dir, g, kmem, incidents } = h
  const syncNow = (now: number) => sync(h, now)
  const parsed = () => parsedIn(dir)
  const measures = kageletMeasures({ store, tripwires: () => o.tripwires() ?? {}, settings: () => ({ measureMinutes: kl.measureMinutes || 60, trendRuns: kl.trendRuns || 5 }),
    event: (who, detail) => ledgers.event({ kind: 'objective', who, trace: '', chain: '', detail }) })
  const jobGoals = jobMeasures(o)
  const reviewHeld = reviewOf(o, dir)
  const board = (key: string) => { const k = parsed().find(x => x.key === key); return k && measures.board(k.name, k.objective) }
  const manager = kageletManager({ dir, max: h.max, ledgers, sync: syncNow, runNow: o.runNow, store, envCommand: kl.dbRead?.command ?? undefined, log, measures, hide: o.hide, ...(o.readRoutes && { routes: o.readRoutes }), ...(kl.ownersMax !== undefined && { ownersMax: kl.ownersMax }), ...(o.openHome && { openHome: o.openHome }) })
  const notes = ownerNotes(store, () => ({ kept: kl.notesKept ?? NOTE_CAP.kept, chars: kl.noteChars ?? NOTE_CAP.chars }))
  const lanes = { dir, store, ledgers, deliver: kageletDeliver(notes, o.toSession, board), idle: o.idle, granted: (key: string) => g.grants.has(key), paused: o.paused, capUsd: h.caps.each, log, memory: (name: string) => kmem.notes(name) }
  const handovers = kageletHandovers({ ...lanes, answer: o.toSession, startError: o.startError, notify: o.notify, check: draft => checkDraft(draft, p => askOnce(o)({ model: cheapModel(o), ...p })) })
  h.onStop = handovers.stopped
  const routes = withHandovers(kageletRoutes({ ...lanes, runs: o.runs, chainUsd: h.caps.chain, done: incidents.ended }), handovers)
  const needs = kageletNeeds({ store, deliver: o.toSession, idle: o.idle, paused: o.paused, waiting: cells => ledgers.add('waiting', cells), perDay: () => kl.needsPerDay || 5, log })
  const t: Talk = { h, notes, manager, handovers, needs }
  return {
    dir, kmem, manager, routes, sync: syncNow, notes, needs, board, measures, reviewHeld,
    incidents: { ...incidents, stopped: (key: string, trace: string | undefined) => { handovers.stopped(key); incidents.stopped(key, trace) } },
    tell: (name: string, text: string, runNow: boolean, now = Date.now(), from?: AskedFrom, needId?: string) => tell(t, name, text, runNow, now, from, needId),
    tellFrom: (key: string) => (name: string, text: string, runNow: boolean, chat?: { channel: string; thread_ts: string }, needId?: string) => tell(t, name, text, runNow, Date.now(), chat && { ...chat, key }, needId),
    ask: (chat: string, thread: string, name: string, from: string, text: string, now = Date.now()) => ask(t, chat, thread, name, from, text, now),
    alwaysAllow: (key: string, tool: string, input: Record<string, unknown>) => alwaysAllow(o, dir, key, tool, input),
    ...grantsIn(dir),
    measured: () => {
      const byOwner = new Set(parsed().filter(k => k.by === 'owner').map(k => k.name))
      return [
        ...measures.approvals().map(m => ({ of: 'kagelet' as const, ...m, inFile: byOwner.has(m.name) })),
        ...jobGoals.approvals().map(m => ({ of: 'job' as const, ...m, inFile: false })),
      ]
    },
    disallow: (name: string, command: string, now = Date.now()) => {
      const done = rewrite(o, dir, name, text => removeAllow(text, command), 'the owner removed an always allow')
      if (done) syncNow(now)
      return done
    },
    unask: (name: string, list: 'people' | 'owners', id: string, now = Date.now()) => {
      const done = rewrite(o, dir, name, text => removeListed(text, list, id), `the owner removed an id from ${list}`)
      if (done) syncNow(now)
      return done
    },
    unmeasure: (of: 'kagelet' | 'job', name: string) => (of === 'job' ? jobGoals : measures).forget(name),
    peopleIn: (chat: string, thread: string) => askable(parsed(), chat, thread).map(k => ({ name: k.name, people: [...k.people ?? [], ...k.owners ?? []] })),
    measure: (now: number) => Promise.all([measures.tick(parsed(), now).catch(e => log('kagelet measure failed', e)), jobGoals.tick(now)]),
    jobGoals,
    trends: (now = Date.now()) => [
      ...parsed().flatMap(k => { const m = k.objective && !k.paused && measures.lastMoved(k.name, k.objective.measure, now); return m && k.objective ? [{ who: `kagelet ${k.name}`, key: k.key, objective: k.objective, value: m.value, movedAt: m.at }] : [] }),
      ...store.schedules().flatMap(s => { const m = s.objective && jobGoals.lastMoved(s.id, s.objective.measure, now); return m && s.objective ? [{ who: `job ${s.id}`, key: s.key, objective: s.objective, value: m.value, movedAt: m.at }] : [] }),
    ],
    active: (name: string) => parsed().some(k => k.name === name && !k.paused && g.grants.has(k.key)),
    lanes: () => g.grants.keys(),
    grantOf: (key: string) => g.grants.get(key) ?? (key.includes('#side-kagelet-') || key.includes('#side-kdream-') ? [] : undefined),
    ...laneRules(parsed),
    modelOf: (key: string) => g.models.get(key),
    allowOf: (key: string) => g.allows.get(key) ?? [],
    budgetOf: (key: string) => key.includes('#side-kagelet-') ? budgetLeft(rowsIn(dir, ledgers.text('costs'), Date.now()), key, h.caps) : undefined,
  }
}
