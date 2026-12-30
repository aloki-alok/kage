import { hubFiles } from './config-files.ts'
import type { DatabaseSync } from 'node:sqlite'
import { openDb } from './sqlite.ts'
import { log } from './log.ts'
import { costRows, ESTIMATED, lastTotals, trailEvent, trailLine, tsvRow, turnCost, type Tokens } from '../core/ledgers.ts'
import { priceBook } from '../core/price-book.ts'
import { eventRow, whoOf, type EventKind, type KageEvent, type TurnFacts } from '../core/events.ts'
import { COST_FLAG } from '../core/kagelets/kagelet.ts'
import { postedEvent } from '../core/post-kinds.ts'

type LedgerName = 'flags' | 'issue-reports' | 'issue-links' | 'waiting' | 'posted' | 'prod-actions' | 'costs' | 'runs' | 'commands' | 'reports' | 'db-reads' | 'phone-calls' | 'grants' | 'verdicts' | 'card-verdicts' | 'boots' | 'trust-steps' | 'trust-shadow' | 'trust-proposals' | 'promises' | 'thoughts' | 'reply-patterns' | 'mentions'
export type Ledgers = ReturnType<typeof openLedgers>

function schema(db: DatabaseSync) {
  db.exec(`create table if not exists ledger (
    id integer primary key autoincrement,   -- the order rows were written in
    name text not null, at text not null,
    cells text not null                     -- JSON array: the columns after the time
  ); create index if not exists ledger_name on ledger (name, id)`)
  db.exec(`create table if not exists events (
    id integer primary key autoincrement,
    at text not null, kind text not null, who text not null, trace text not null, chain text not null,
    detail text not null, transcript text not null
  ); create index if not exists events_at on events (at)`)
}

function rowEvent(name: LedgerName, cells: string[], event: (e: Parameters<typeof eventRow>[0]) => void, kind?: string) {
  const post = name === 'posted' ? postedEvent(cells, kind) : undefined
  if (post) event(post)
  if (name === 'grants') {
    const [who = '', status = '', why = '', tools = 'db_read'] = cells
    event({ kind: ['read', 'granted', 'standing'].includes(status) ? 'grant' : status === 'revoked' ? 'revoke' : 'refusal', who, trace: '', detail: `${tools}${['read', 'standing', 'revoked'].includes(status) ? ` ${status}` : ''}: ${why}` })
  }
  if (name === 'card-verdicts') event({ kind: 'card', who: 'hub', trace: '', detail: `answered ${cells[4] ?? ''}` })
  if (name === 'reports' && cells[0]?.startsWith(COST_FLAG)) event({ kind: 'cost-flag', who: cells[0].slice(COST_FLAG.length), trace: '', detail: cells[1] ?? '' })
}

function pruneEvents(db: DatabaseSync, cutoff: string) {
  const before = cutoff.slice(0, 10)
  db.exec('begin immediate')
  try {
    db.prepare(`insert into events (at, kind, who, trace, chain, detail, transcript)
      select day || 'T00:00:00.000Z', 'day-summary', '', '', '', group_concat(kind || ' ' || n, ', '), ''
      from (select substr(at, 1, 10) day, kind, count(*) n from events where at < ? and kind != 'day-summary' group by day, kind)
      group by day`).run(before)
    db.prepare("delete from events where at < ? and kind != 'day-summary'").run(before)
    db.exec('commit')
  } catch (e) { db.exec('rollback'); throw e }
}

export function openLedgers(dir: string, now = () => new Date().toISOString(), trail?: (line: string) => void, added?: (name: LedgerName, cells: string[]) => void) {
  const db = openDb(hubFiles(dir).db)
  schema(db)
  const insert = db.prepare('insert into ledger (name, at, cells) values (?, ?, ?)')
  const insertEvent = db.prepare('insert into events (at, kind, who, trace, chain, detail, transcript) values (?, ?, ?, ?, ?, ?, ?)')

  const newRows = db.prepare('select id, at, cells from ledger where name = ? and id > ? order by id')
  const read = new Map<LedgerName, { id: number; text: string }>()
  const grown = (name: LedgerName) => {
    const had = read.get(name) ?? { id: 0, text: '' }
    const rows = newRows.all(name, had.id) as { id: number; at: string; cells: string }[]
    if (!rows.length) return had.text
    const text = had.text + tsvOf(rows)
    read.set(name, { id: rows.at(-1)!.id, text })
    return text
  }

  const event = (e: Parameters<typeof eventRow>[0]) => {
    const r = eventRow(e)
    try { insertEvent.run(now(), r.kind, r.who, r.trace, r.chain, r.detail, r.transcript) } catch (err) { log('event write failed', e.kind, err) }
    trail?.(trailEvent(r))
  }
  return {
    add(name: LedgerName, cells: string[], kind?: string) {
      try { insert.run(name, now(), JSON.stringify(cells.map(c => c.replace(/[\t\r\n]+/g, ' ')))) } catch (e) { log('ledger write failed', name, e) }
      trail?.(trailLine(name, cells.map(c => c.replace(/[\t\r\n]+/g, ' '))))
      added?.(name, cells)
      rowEvent(name, cells, event, kind)
    },
    text(name: LedgerName, since?: string): string {
      try { return since === undefined ? grown(name) : ledgerText(db, name, since) } catch (e) { log('ledger read failed', name, e); return '' }
    },
    event,
    events: (day: string) => eventsOn(db, day),
    eventsAfter: (id: number, limit: number) => db.prepare("select id, at, kind, who, trace, chain, detail, transcript from events where id > ? and kind != 'day-summary' order by id limit ?")
      .all(id, limit).map(r => ({ ...r }) as KageEvent & { id: number }),
    maxEventId: () => Number((db.prepare('select coalesce(max(id), 0) n from events').get() as { n: number }).n),
    pruneEvents: (cutoff: string) => pruneEvents(db, cutoff),
    close: () => db.close(),
  }
}

const tsvOf = (rows: { at: string; cells: string }[]) => rows.map(r => tsvRow([r.at, ...JSON.parse(r.cells) as string[]])).join('')
export const ledgerText = (db: DatabaseSync, name: LedgerName, since = '') =>
  tsvOf(db.prepare('select at, cells from ledger where name = ? and at >= ? order by id').all(name, since) as { at: string; cells: string }[])

export const eventsOn = (db: DatabaseSync, day: string) =>
  db.prepare('select at, kind, who, trace, chain, detail, transcript from events where at >= ? and at < ? order by id')
    .all(day, `${day}\uffff`).map(r => ({ ...r }) as KageEvent)

type Result = TurnFacts & { estimated?: boolean }
const endDetail = (cost: string, r: Result | undefined, rest: string) => [
  `${cost}, ${rest}`,
  ...r ? [`outcome=${r.outcome}`, `start=${r.start}`, ...r.compactions ? [`compactions=${r.compactions}`] : [], ...r.estimated ? [`cost=${ESTIMATED}`] : []] : [],
].join(' ')

const SILENT_MS = 90_000
type Started = { waits?: boolean; scheduled?: boolean; job?: string; resumed?: boolean; rerun?: string; handoff?: { chain: string; hops: number } }
export function runEvents(l: Pick<Ledgers, 'event'>, newId: () => string, clock = Date.now) {
  const open = new Map<string, { trace: string; chain: string; hops: number; reported: boolean; refused: boolean }>(), results = new Map<string, Result>()
  const times = new Map<string, { at: number; posted?: number; waits?: boolean }>()
  const emit = (key: string, kind: EventKind, detail: string, transcript = ''): void => {
    if (!open.has(key) && (kind === 'tool' || kind === 'refusal' || kind === 'report')) start(key, 'next turn')
    const r = open.get(key)
    if (r && kind === 'report') r.reported = true
    if (r && kind === 'refusal') r.refused = true
    l.event({ kind, who: whoOf(key), trace: r?.trace ?? '', chain: r?.chain ?? '', detail, transcript })
  }
  const end = (key: string, detail: string, transcript = '') => {
    const r = open.get(key), t = times.get(key) ?? { at: clock() }
    if (!r) return
    const took = `${r.reported ? 'reported' : 'no report'}, ms=${clock() - t.at}${t.posted != null ? ` first_post_ms=${t.posted}` : ''}`
    emit(key, 'run.end', endDetail(detail, results.get(key), took), transcript)
    results.delete(key)
    open.delete(key)
    times.delete(key)
  }
  function start(key: string, detail: string, o: { fresh?: boolean; chain?: string; hops?: number } = {}) {
    if (open.has(key) && !o.fresh) return
    end(key, 'cut: no result')
    open.set(key, { trace: newId(), chain: o.chain ?? '', hops: o.hops ?? 0, reported: false, refused: false })
    times.set(key, { at: clock() })
    emit(key, 'run.start', detail)
  }
  const posted = (key: string) => { const t = times.get(key); if (t && t.posted == null) t.posted = clock() - t.at }
  const result = (key: string, r: Result) => { if (open.has(key)) results.set(key, r) }
  const started = (key: string, task: Started, sender: string, busy: boolean) => {
    const what = task.scheduled ? `scheduled ${task.job ?? ''}` : `task from the ${sender}`
    const fresh = !!task.scheduled && !busy, opens = fresh || !open.has(key)
    start(key, task.resumed ? `${what} rerun=${task.rerun ?? 'restart'}` : what, { fresh, ...task.handoff && { chain: task.handoff.chain, hops: task.handoff.hops } })
    if (opens && task.waits) times.get(key)!.waits = true
  }
  const silent = (key: string) => {
    const t = times.get(key)
    if (!t?.waits || t.posted != null || clock() - t.at < SILENT_MS) return false
    t.waits = false
    return true
  }
  return { start, started, emit, end, posted, silent, result, of: (key: string) => open.get(key) }
}

export function costRecorder(l: Pick<Ledgers, 'add' | 'text'>) {
  const past = l.text('costs'), totals = lastTotals(past), book = priceBook(costRows(past))
  const sessions = new Map<string, string | undefined>()
  return (key: string, total: number, resumed: boolean, tokens?: Tokens, session?: string, guessed?: () => void) => {
    const known = sessions.get(key), another = session !== undefined && known !== session
    const startedNew = !resumed && another
    const cost = turnCost(startedNew ? undefined : totals.get(key), total, resumed, resumed && another && known !== undefined)
    if (cost === undefined) return undefined
    const estimated = cost === null, usd = cost ?? book.estimate(key, tokens, total)
    totals.set(key, total)
    sessions.set(key, session)
    book.note({ key, usd, tokens, estimated })
    const counts = tokens ? [tokens.input, tokens.cacheWrite, tokens.cacheRead, tokens.output, tokens.who].map(String) : estimated ? ['', '', '', '', ''] : []
    l.add('costs', [key, String(usd), String(total), ...counts, ...estimated ? [tokens?.model ?? '', ESTIMATED] : tokens?.model ? [tokens.model] : []])
    if (estimated) guessed?.()
    return usd
  }
}
