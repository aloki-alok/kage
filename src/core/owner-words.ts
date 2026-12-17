import { typedInApp } from './task.ts'
import { ownerQuoted, taskBody } from './chat.ts'
import { ownerWords } from './trust.ts'

const MIN_QUOTE = 12
export const plain = (t: string) => t.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, ' ').trim()

function contentText(c: unknown): string | undefined {
  if (typeof c === 'string') return c
  if (!Array.isArray(c)) return undefined
  const texts = (c as { type?: string; text?: string }[]).filter(b => b.type === 'text' && b.text).map(b => b.text!)
  return texts.length ? texts.join('\n') : undefined
}

export function ownerMessages(lines: string[]) {
  const out: { text: string; app: boolean }[] = []
  for (const raw of lines) {
    let r: { type?: string; message?: { content?: unknown } }
    try { r = JSON.parse(raw) } catch { continue }
    const content = r.type === 'user' ? contentText(r.message?.content) : undefined
    if (content === undefined) continue
    const body = taskBody(content), words = ownerWords(body)
    const app = body.startsWith(typedInApp(''))
    if (words !== undefined) out.push({ text: words, app })
    for (const text of ownerQuoted(body)) out.push({ text, app })
  }
  return out
}

export function ownerText(lines: string[]): string {
  return ownerMessages(lines).map(m => m.text).join('\n')
}

export function ownerQuoteRefusal(owner: Record<string, string>, key: string, quote: string): string | undefined {
  const said = owner[key]
  if (said === undefined) return `${key} is not a thread of this dream`
  if (plain(quote).length < MIN_QUOTE) return `a quote is shorter than ${MIN_QUOTE} characters`
  if (!plain(said).includes(plain(quote))) return `the quote is not the owner's words in ${key}`
  return undefined
}
