import { findSecret } from './outbound.ts'
import { oneLine } from './text.ts'

export type Thought = { id: string; kind: 'note' | 'todo'; day: string; text: string }
const TEXT_MAX = 4000, FOUND_MAX = 20, DUE_MAX = 5, LINE_MAX = 300

export const keptRow = (t: Thought) => ['kept', t.id, t.kind, t.day, JSON.stringify(t.text)]
export const doneRow = (id: string) => ['done', id]
export const shownRow = (id: string) => ['shown', id]

function savedText(cell: string): string | undefined {
  try { return String(JSON.parse(cell)) } catch { return undefined }
}

function openThoughts(tsv: string) {
  const open = new Map<string, Thought & { shown: boolean }>()
  for (const line of tsv.split('\n')) {
    const [, status, id = '', kind = '', day = '', cell = ''] = line.split('\t')
    const text = status === 'kept' ? savedText(cell) : undefined
    if (text !== undefined) open.set(id, { id, kind: kind === 'todo' ? 'todo' : 'note', day, text, shown: false })
    if (status === 'done') open.delete(id)
    const seen = status === 'shown' && open.get(id)
    if (seen) seen.shown = true
  }
  return [...open.values()]
}

const isDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day)) && new Date(day).toISOString().startsWith(day)

export function thoughtRefusal(text: string, day: string): string | undefined {
  if (!text.trim()) return 'there is no text to save'
  if (text.length > TEXT_MAX) return `a thought holds ${TEXT_MAX} characters at most`
  if (findSecret(text)) return 'it holds something that looks like a password, key or other secret, and those are never saved here'
  if (day && !isDay(day)) return `${day} is not a day, write it as YYYY-MM-DD`
  return undefined
}

export function findThoughts(tsv: string, words: string): Thought[] {
  const asked = words.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean)
  return openThoughts(tsv).reverse()
    .map(t => ({ t, hits: asked.filter(w => t.text.toLowerCase().includes(w)).length }))
    .filter(x => !asked.length || x.hits)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, FOUND_MAX)
    .map(({ t: { shown: _, ...t } }) => t)
}

export const isOpenThought = (tsv: string, id: string) => openThoughts(tsv).some(t => t.id === id)

export const holdsThought = (tsv: string, { kind, day, text }: Omit<Thought, 'id'>) =>
  openThoughts(tsv).some(t => t.kind === kind && t.day === day && t.text === text)

export const dueThoughts = (tsv: string, today: string): Thought[] =>
  openThoughts(tsv).filter(t => t.day && t.day <= today && !t.shown).slice(0, DUE_MAX).map(({ shown: _, ...t }) => t)

export function thoughtNote(due: Thought[]): string | undefined {
  if (!due.length) return undefined
  return ['*You wanted this back today*', ...due.map(t => `• ${oneLine(t.text).slice(0, LINE_MAX)}`)].join('\n')
}
