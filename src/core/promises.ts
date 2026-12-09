import { ownerQuoted, taskBody } from './chat.ts'
import { ownerWords } from './trust.ts'
import { oneLine } from './text.ts'

export type OwnerPromise = { key: string; quote: string; what: string; due: string }
type Dropped = { promise: OwnerPromise; why: string }

const MAX_PROMISES = 10, AHEAD_DAYS = 30, LATE_DAYS = 1, MIN_QUOTE = 12, DAY = 86_400_000
const DATE = /^\d{4}-\d{2}-\d{2}$/
const plain = (t: string) => t.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim()
const QUOTE_MAX = 300, WHAT_MAX = 200
const idOf = (key: string, quote: string) => `${key}\t${plain(quote)}`
const stored = (p: OwnerPromise): OwnerPromise => ({ ...p, what: oneLine(p.what).slice(0, WHAT_MAX), quote: oneLine(p.quote).slice(0, QUOTE_MAX) })

function contentText(c: unknown): string | undefined {
  if (typeof c === 'string') return c
  if (!Array.isArray(c)) return undefined
  const texts = (c as { type?: string; text?: string }[]).filter(b => b.type === 'text' && b.text).map(b => b.text!)
  return texts.length ? texts.join('\n') : undefined
}

export function ownerText(lines: string[]): string {
  const out: string[] = []
  for (const raw of lines) {
    let r: { type?: string; message?: { content?: unknown } }
    try { r = JSON.parse(raw) } catch { continue }
    const content = r.type === 'user' ? contentText(r.message?.content) : undefined
    if (content === undefined) continue
    const body = taskBody(content), words = ownerWords(body)
    out.push(...words === undefined ? [] : [words], ...ownerQuoted(body))
  }
  return out.join('\n')
}

export const promiseRow = (p: OwnerPromise) => { const s = stored(p); return ['open', s.key, s.due, s.what, s.quote] }
export const shownRow = (p: OwnerPromise) => ['shown', p.key, p.quote]

function promisesOf(tsv: string): Map<string, OwnerPromise & { open: boolean }> {
  const all = new Map<string, OwnerPromise & { open: boolean }>()
  for (const line of tsv.split('\n')) {
    const [, status, key = '', a = '', b = '', c = ''] = line.split('\t')
    if (status === 'open') all.set(idOf(key, c), { key, due: a, what: b, quote: c, open: true })
    if (status === 'shown') { const p = all.get(idOf(key, a)); if (p) p.open = false }
  }
  return all
}

const dayOf = (date: string) => { const t = Date.parse(`${date}T00:00:00Z`); return DATE.test(date) && Number.isFinite(t) && new Date(t).toISOString().startsWith(date) ? t / DAY : NaN }

function refusal(p: OwnerPromise, owner: Record<string, string>, today: number, known: ReadonlySet<string>): string | undefined {
  const said = owner[p.key]
  if (said === undefined) return `${p.key} is not a thread of this dream`
  if (plain(p.quote).length < MIN_QUOTE) return `a quote is shorter than ${MIN_QUOTE} characters`
  if (!plain(said).includes(plain(p.quote))) return `the quote is not the owner's words in ${p.key}`
  const due = dayOf(p.due)
  if (!(due >= today - LATE_DAYS && due <= today + AHEAD_DAYS)) return `due ${p.due} is not a date from ${LATE_DAYS} day ago to ${AHEAD_DAYS} days ahead`
  if (!oneLine(p.what)) return 'it says nothing to do'
  if (known.has(idOf(p.key, p.quote))) return 'that promise is already on file'
  return undefined
}

export function checkPromises(promises: OwnerPromise[], owner: Record<string, string>, o: { today: string; known: string }): { kept: OwnerPromise[]; dropped: Dropped[] } {
  const known = new Set(promisesOf(o.known).keys()), today = dayOf(o.today)
  const kept: OwnerPromise[] = [], dropped: Dropped[] = []
  for (const p of promises.map(stored)) {
    const why = refusal(p, owner, today, known) ?? (kept.length >= MAX_PROMISES ? `over ${MAX_PROMISES} promises tonight` : undefined)
    if (why) { dropped.push({ promise: p, why }); continue }
    kept.push(p)
    known.add(idOf(p.key, p.quote))
  }
  return { kept, dropped }
}

export const duePromises = (tsv: string, today: string): OwnerPromise[] =>
  [...promisesOf(tsv).values()].filter(p => p.open && p.due <= today).map(({ open: _, ...p }) => p)

export function promiseNote(due: OwnerPromise[], placeOf: (key: string) => string): string | undefined {
  if (!due.length) return undefined
  return [`*You said you would (${due.length})*`, ...due.map(p => `• ${placeOf(p.key)}: ${oneLine(p.what)} (you said "${oneLine(p.quote)}", for ${p.due})`)].join('\n')
}
