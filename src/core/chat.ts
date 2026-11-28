import { REPLY_TOOL, short, stepTitle, toolName } from './transcript.ts'

export type ChatEntry =
  | { kind: 'asked' | 'note' | 'reply'; at: number; text: string }
  | { kind: 'step'; at: number; id: string; tool: string; title: string; detail: string }
  | { kind: 'result'; at: number; of: string; text: string; failed: boolean; images: number }

const KEEP = 20_000
export const TOKEN_SHAPES: [RegExp, string][] = [
  [/\b(?:xox[abposr]-[\w-]+|xapp-[\w-]+|gh[pousr]_\w{20,}|github_pat_\w{20,}|sk-[\w-]{20,}|AKIA[0-9A-Z]{16})/g, '[token]'],
  [/\bBearer\s+[\w.~+/=-]{8,}/gi, 'Bearer [token]'],
]

export function maskSecrets(text: string, known: readonly string[]): string {
  const values = known.filter(k => k.length >= 8).sort((a, b) => b.length - a.length)
  const plain = values.reduce((t, v) => t.replaceAll(v, '[secret]'), text)
  return TOKEN_SHAPES.reduce((t, [re, to]) => t.replace(re, to), plain)
}

const cut = (s: string) => s.length > KEEP ? `${s.slice(0, KEEP)}\n(${s.length - KEEP} more characters)` : s
const channelBody = (s: string) => /^<channel [^>]*>\n([\s\S]*?)\n?<\/channel>\s*$/.exec(s)?.[1] ?? s
const detailOf = (i: Record<string, unknown>) => typeof i.command === 'string' ? i.command : JSON.stringify(i, null, 2)

type Block = { type?: string; id?: string; tool_use_id?: string; text?: string; name?: string; input?: Record<string, unknown>; is_error?: boolean; content?: unknown }
type Line = { type?: string; isMeta?: boolean; timestamp?: string; message?: { content?: unknown } }

function resultOf(b: Block, at: number): ChatEntry {
  const parts: Block[] = typeof b.content === 'string' ? [{ type: 'text', text: b.content }] : Array.isArray(b.content) ? b.content : []
  const text = parts.filter(p => p.type === 'text').map(p => p.text ?? '').join('\n')
  return { kind: 'result', at, of: b.tool_use_id ?? '', text: cut(text), failed: b.is_error === true, images: parts.filter(p => p.type === 'image').length }
}

function fromAssistant(b: Block, at: number): ChatEntry[] {
  if (b.type === 'text' && b.text?.trim()) return [{ kind: 'note', at, text: b.text.trim() }]
  if (b.type !== 'tool_use' || !b.name) return []
  const i = b.input ?? {}
  if (REPLY_TOOL.test(b.name)) return [{ kind: 'reply', at, text: String(i.text ?? '') }]
  return [{ kind: 'step', at, id: b.id ?? '', tool: toolName(b.name), title: short(stepTitle(i)), detail: cut(detailOf(i)) }]
}

function entriesOf(raw: string): ChatEntry[] {
  let r: Line
  try { r = JSON.parse(raw) } catch { return [] }
  if (r.isMeta) return []
  const at = Date.parse(r.timestamp ?? '') || 0, content = r.message?.content
  if (r.type === 'user' && typeof content === 'string') return [{ kind: 'asked', at, text: channelBody(content).trim() }]
  if (!Array.isArray(content)) return []
  if (r.type === 'assistant') return (content as Block[]).flatMap(b => fromAssistant(b, at))
  if (r.type === 'user') return (content as Block[]).filter(b => b.type === 'tool_result').map(b => resultOf(b, at))
  return []
}

const masked = (e: ChatEntry, mask: (s: string) => string): ChatEntry =>
  e.kind === 'step' ? { ...e, title: mask(e.title), detail: mask(e.detail) } : { ...e, text: mask(e.text) }

export const chatEntries = (lines: readonly string[], mask: (s: string) => string): ChatEntry[] => lines.flatMap(entriesOf).map(e => masked(e, mask))
