import { SEARCH_LEAST } from './app-contract.ts'

const MOST_WORDS = 8, LEAD = 24, LONG = 160

export function searchWords(query: string): string[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean).slice(0, MOST_WORDS)
  return words.join(' ').length < SEARCH_LEAST ? [] : words
}

export const saysAll = (text: string, words: readonly string[]) => {
  const lower = text.toLowerCase()
  return words.every(w => lower.includes(w))
}

export function snippetOf(text: string, words: readonly string[]): string {
  const line = text.replace(/\s+/g, ' ').trim()
  const first = Math.max(0, line.toLowerCase().indexOf(words[0] ?? ''))
  const lead = first > LEAD ? line.lastIndexOf(' ', first - LEAD) + 1 : 0
  const from = first - lead > LEAD * 2 ? first - LEAD : lead
  const cut = line.slice(from, from + LONG)
  return `${from > 0 ? '…' : ''}${cut.trim()}${from + LONG < line.length ? '…' : ''}`
}
