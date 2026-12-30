import { oneLine } from './text.ts'

export const ABOUT = {
  customers_hurt: 'now',
  needs_owner: 'now',
  asked_for: 'now',
  news: 'roundup',
  all_fine: 'roundup',
} as const
export type About = keyof typeof ABOUT
export const ABOUTS = Object.keys(ABOUT) as [About, ...About[]]
export const isAbout = (v: unknown): v is About => typeof v === 'string' && Object.hasOwn(ABOUT, v)

export type Kept = { at: number; from: string; text: string; about?: About }
export type Line = { headline: string; updates: number; text: string }

const MOST_LINES = 5
const HEADLINE_MAX = 140

export function headlineOf(text: string): string {
  const lines = text.split('\n').filter(l => l.trim()), said = lines.findIndex(l => !l.trimEnd().endsWith(':'))
  const first = lines.slice(0, said + 1 || 1).map((l, i) => i ? l.replace(/^\s*(?:[•*-]|\d+\.)\s+/, '').trimEnd() : l.trimEnd()).join(' ')
  const bold = /^\s*\*([^*\n]+)\*/.exec(first)?.[1]
  const headline = oneLine(bold ?? /^.*?[.!?](?=\s|$)/.exec(first)?.[0] ?? first).trim()
  return headline.length > HEADLINE_MAX ? `${headline.slice(0, HEADLINE_MAX).trimEnd()}…` : headline
}

const allFine = (all: Kept[]) => all.every(k => k.about === 'all_fine')
const fromJob = (all: Kept[]) => all[0]!.from.startsWith('job ')

function linesOf(kept: Kept[]): Line[] {
  const bySource = new Map<string, Kept[]>()
  for (const k of [...kept].sort((a, b) => a.at - b.at)) bySource.set(k.from, [...bySource.get(k.from) ?? [], k])
  return [...bySource.values()].sort((a, b) => Number(allFine(a)) - Number(allFine(b)) || Number(fromJob(b)) - Number(fromJob(a)) || b.at(-1)!.at - a.at(-1)!.at)
    .map(all => ({ headline: headlineOf(all.at(-1)!.text), updates: all.length, text: all.map(k => k.text).join('\n\n') }))
}

const numbered = (lines: Line[]) => lines.map((l, i) => `${i + 1}. ${l.headline}${l.updates > 1 ? ` (${l.updates} updates)` : ''}`)

export function roundupNote(kept: Kept[]): { text: string; shown: Line[] } | undefined {
  if (!kept.length) return undefined
  const shown = linesOf(kept), left = shown.length - MOST_LINES
  const how = `Send \`more 1\` here for the details${left > 0 ? `, and \`more\` lists the other ${left}` : ''}.`
  return { text: ['*Roundup*', ...numbered(shown).slice(0, MOST_LINES), how].join('\n'), shown }
}

export function roundupMore(shown: Line[], n: number | undefined): string {
  if (!shown.length) return 'The last roundup is empty.'
  if (n === undefined) return numbered(shown).join('\n')
  return shown[n - 1]?.text ?? `The last roundup has no line ${n}. It has ${shown.length}.`
}
