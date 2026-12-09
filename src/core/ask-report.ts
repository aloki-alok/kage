import { isLearnable, reachForm, type TrustLine } from './trust.ts'

const WINDOW_DAYS = 14, DAY = 86_400_000

type TypedRow = { who: string; kind: string; asks: number; threads: number; hadYes: number; learnable: boolean }
type CardRow = { kind: string; asks: number; threads: number; hadYes: number }
type AskReport = { typed: TypedRow[]; untyped: { asks: number; threads: number }; cards: CardRow[]; skipped: number }

const rowsOf = (tsv: string) => tsv.split('\n').filter(Boolean).map(l => l.split('\t'))

function bump<T extends { asks: number; hadYes: number }>(groups: Map<string, { row: T; threads: Set<string> }>, id: string, fresh: () => T, thread: string, covered: boolean) {
  const g = groups.get(id) ?? { row: fresh(), threads: new Set<string>() }
  g.row.asks++
  if (covered) g.row.hadYes++
  g.threads.add(thread)
  groups.set(id, g)
}

const settle = <T extends { threads: number }>(groups: Map<string, { row: T; threads: Set<string> }>) =>
  [...groups.values()].map(g => ({ ...g.row, threads: g.threads.size })).sort((a, b) => b.threads - a.threads)

function typedAsks(rows: string[][], lines: TrustLine[], inWindow: (when: string) => boolean) {
  const groups = new Map<string, { row: TypedRow; threads: Set<string> }>()
  const untyped = { asks: 0, threads: new Set<string>() }
  for (const [when = '', status, thread = '', , , kind = '', reach = '', who = ''] of rows) {
    if (status !== 'open' || !inWindow(when)) continue
    if (!kind || !who) { untyped.asks++; untyped.threads.add(thread); continue }
    const learnable = isLearnable(kind)
    const covered = learnable && lines.some(l => l.who === who && l.kind === kind && l.answer === 'yes' && (reachForm(kind, l.reach) ?? l.reach) === reach && l.at < when)
    bump(groups, `${who}\t${kind}`, () => ({ who, kind, asks: 0, threads: 0, hadYes: 0, learnable }), thread, covered)
  }
  return { typed: settle(groups), untyped: { asks: untyped.asks, threads: untyped.threads.size } }
}

function cardAsks(rows: string[][], inWindow: (when: string) => boolean) {
  const groups = new Map<string, { row: CardRow; threads: Set<string> }>()
  const allowed = new Set<string>()
  for (const [when = '', thread = '', , kind = '', fp = '', owner = ''] of rows) {
    if (inWindow(when)) bump(groups, kind, () => ({ kind, asks: 0, threads: 0, hadYes: 0 }), thread, allowed.has(fp))
    if (owner === 'allow' || owner === 'always') allowed.add(fp)
  }
  return settle(groups)
}

export function askReport(o: { waiting: string; cards: string; steps: string; lines: TrustLine[]; now: number }): AskReport {
  const since = o.now - WINDOW_DAYS * DAY
  const inWindow = (when: string) => Date.parse(when) >= since
  return {
    ...typedAsks(rowsOf(o.waiting), o.lines, inWindow),
    cards: cardAsks(rowsOf(o.cards), inWindow),
    skipped: rowsOf(o.steps).filter(([when = '']) => inWindow(when)).length,
  }
}

const table = (head: string[], rows: (string | number)[][]) => {
  const all = [head, ...rows.map(r => r.map(String))]
  const widths = head.map((_, i) => Math.max(...all.map(r => r[i]!.length)))
  return all.map(r => r.map((c, i) => c.padEnd(widths[i]!)).join('  ').trimEnd())
}

export function askReportText(r: AskReport): string {
  const asks = r.typed.reduce((n, t) => n + t.asks, 0) + r.untyped.asks + r.cards.reduce((n, c) => n + c.asks, 0)
  if (!asks) return `No asks reached you in the last ${WINDOW_DAYS} days.`
  const threads = r.typed.reduce((n, t) => n + t.threads, 0) + r.untyped.threads + r.cards.reduce((n, c) => n + c.threads, 0)
  const hadYes = r.typed.reduce((n, t) => n + t.hadYes, 0) + r.cards.reduce((n, c) => n + c.hadYes, 0)
  const out = [`${asks} asks in ${threads} threads in the last ${WINDOW_DAYS} days. ${hadYes} came after you had said yes to the same thing.`]
  if (r.skipped) out.push(`${r.skipped} more ran with no ask, on a yes you saved.`)
  if (r.typed.length) out.push('', ...table(['Teammate', 'Kind', 'Asks', 'Threads', 'After a yes'], r.typed.map(t => [t.who, t.learnable ? t.kind : `${t.kind} (always asks)`, t.asks, t.threads, t.hadYes])))
  if (r.cards.length) out.push('', ...table(['Card kind', 'Asks', 'Threads', 'Same call allowed before'], r.cards.map(c => [c.kind, c.asks, c.threads, c.hadYes])))
  if (r.untyped.asks) out.push('', `${r.untyped.asks} ${r.untyped.asks === 1 ? 'question' : 'questions'} with no kind. Kage cannot learn from ${r.untyped.asks === 1 ? 'it' : 'them'} yet.`)
  return out.join('\n')
}
