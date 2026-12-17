import { ownerQuoteRefusal, plain } from './owner-words.ts'
import { findSecret } from './outbound.ts'
import { oneLine } from './text.ts'

export type OwnerPromise = { key: string; quote: string; what: string; due: string }
type Dropped = { promise: OwnerPromise; why: string }

const MAX_PROMISES = 10, AHEAD_DAYS = 30, LATE_DAYS = 1, DAY = 86_400_000
const DATE = /^\d{4}-\d{2}-\d{2}$/
const QUOTE_MAX = 300, WHAT_MAX = 200
const idOf = (key: string, quote: string) => `${key}\t${plain(quote)}`
const stored = (p: OwnerPromise): OwnerPromise => ({ ...p, what: oneLine(p.what).slice(0, WHAT_MAX), quote: oneLine(p.quote).slice(0, QUOTE_MAX) })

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
  const bad = ownerQuoteRefusal(owner, p.key, p.quote)
  if (bad) return bad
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

const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
export function reminderZone(zone: string) {
  try { return new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone }
  catch { return Intl.DateTimeFormat().resolvedOptions().timeZone }
}

export const calendarDay = (now: number, zone: string) => new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)

export function appCommitment(key: string, text: string, now: number, zone: string): OwnerPromise | undefined {
  const quote = text.trim()
  if (quote.length > QUOTE_MAX || quote.includes('\t') || findSecret(quote)) return
  const match = /^i(?:['’]ll| will) ([^?!;\r\n]+?) (?:on )?(tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{4}-\d{2}-\d{2})\.?$/i.exec(quote)
  if (!match) return
  const what = match[1]!.trim(), when = match[2]!.toLowerCase()
  if (/\b(next|this|by|before|after|until|from|for|on|every|through|following|last)$/i.test(what)) return
  if (!what || what.length > WHAT_MAX || /\b(?:not|never|if|unless|maybe|probably|might|try|possibly|perhaps|either|or|today|tomorrow|instead|won't|don't)\b|[.,:]\s/i.test(what)) return
  const today = dayOf(calendarDay(now, reminderZone(zone)))
  const weekday = weekdays.indexOf(when)
  const day = when === 'tomorrow' ? today + 1 : weekday < 0 ? dayOf(when) : today + ((weekday - new Date(today * DAY).getUTCDay() + 7) % 7 || 7)
  if (!(day > today && day <= today + AHEAD_DAYS)) return
  return { key, quote, what, due: new Date(day * DAY).toISOString().slice(0, 10) }
}

export const appPromiseRow = (p: OwnerPromise) => ['app', p.key, p.due, p.what, p.quote]
export const appShownRow = (p: OwnerPromise) => ['app-shown', p.key, p.due, p.quote]
const appId = (key: string, due: string, quote: string) => due + '\t' + idOf(key, quote).replace(/\.$/, '')

function appHistory(tsv: string) {
  const all = new Map<string, OwnerPromise>()
  const shown = new Set<string>()
  for (const line of tsv.split('\n')) {
    const [, status, key = '', due = '', what = '', quote = ''] = line.split('\t')
    if (status === 'app') all.set(appId(key, due, quote), { key, due, what, quote })
    if (status === 'app-shown') shown.add(appId(key, due, what))
  }
  return { all, shown }
}

export function knownAppPromise(tsv: string, p: OwnerPromise) {
  return [...appHistory(tsv).all.values()].some(x => x.key === p.key && x.due === p.due && plain(x.quote).includes(plain(p.quote).replace(/\.$/, '')))
}

export function appPromises(tsv: string, today: string) {
  const { all, shown } = appHistory(tsv)
  return [...all].filter(([id, p]) => p.due <= today && !shown.has(id)).map(([, p]) => p)
}
